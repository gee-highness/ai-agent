'use strict';

const { execFile } = require('child_process');
const { humanDelay, retryWithBackoff, createAbortError } = require('./utils');

function createLogger(onEvent) {
    return function logEvent(level, event, meta = {}) {
        const entry = {
            ts: new Date().toISOString(),
            level,
            event,
            ...meta,
        };
        if (typeof onEvent === 'function') {
            onEvent(entry);
        } else {
            console.log(JSON.stringify(entry));
        }
    };
}

function assertNotAborted(signal) {
    if (signal && signal.aborted) {
        throw createAbortError('Automation aborted');
    }
}

function encodePowerShellScript(script) {
    return Buffer.from(String(script), 'utf16le').toString('base64');
}

function runExecFile(file, args = [], opts = {}) {
    const signal = opts.signal;
    const timeout = Number(opts.timeoutMs ?? 120000);
    assertNotAborted(signal);

    return new Promise((resolve, reject) => {
        let settled = false;
        const child = execFile(file, args, { windowsHide: true, timeout }, (error, stdout, stderr) => {
            if (settled) return;
            settled = true;
            if (signal) signal.removeEventListener('abort', onAbort);
            if (error) {
                reject(new Error((stderr || error.message || 'Command failed').trim()));
            } else {
                resolve(String(stdout || ''));
            }
        });

        function onAbort() {
            if (settled) return;
            settled = true;
            try { child.kill('SIGTERM'); } catch {}
            reject(createAbortError('Command aborted'));
        }

        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }
    });
}

async function runCommand(file, args = [], opts = {}) {
    assertNotAborted(opts.signal);
    return retryWithBackoff(() => runExecFile(file, args, opts), {
        retries: opts.retries ?? 1,
        baseDelayMs: opts.baseDelayMs ?? 400,
        signal: opts.signal,
    });
}

const WIN_USER32_DEFS = `
if (-not ([System.Management.Automation.PSTypeName]'Native.WinInput').Type) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Native {
  public static class WinInput {
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  }
}
'@
}
`;

function buildWindowsInputScript(body, targetWindow) {
    const activation = targetWindow
        ? `$ws = New-Object -ComObject WScript.Shell; [void]$ws.AppActivate(${JSON.stringify(String(targetWindow))}); Start-Sleep -Milliseconds 120;`
        : '';
    return `Add-Type -AssemblyName System.Windows.Forms; ${WIN_USER32_DEFS} ${activation}${body}`;
}

async function runInputAction(winBody, linuxArgs, opts = {}) {
    const {
        dryRun = false,
        allowOsInput = false,
        targetWindow = null,
        signal = null,
        log = () => {},
    } = opts;
    assertNotAborted(signal);

    if (dryRun) {
        log('info', 'dry_run_input', {
            platform: process.platform,
            targetWindow: targetWindow || null,
            action: process.platform === 'win32' ? winBody : linuxArgs.join(' '),
        });
        return { dryRun: true };
    }

    if (!allowOsInput) {
        log('info', 'os_input_skipped', { reason: 'allowOsInput is false' });
        return { skipped: true };
    }

    try {
        if (process.platform === 'win32') {
            const script = buildWindowsInputScript(winBody, targetWindow);
            await runExecFile('powershell.exe', ['-NoProfile', '-EncodedCommand', encodePowerShellScript(script)], {
                signal,
                timeoutMs: 15000,
            });
        } else {
            await runExecFile('xdotool', linuxArgs, { signal, timeoutMs: 15000 });
        }
        return { ok: true };
    } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        log('warn', 'input_action_failed', { error: err.message });
        return { ok: false, error: err.message };
    }
}

function escapeSendKeys(text) {
    return String(text).replace(/[+^%~(){}[\]]/g, '{$&}');
}

async function simulateMouseMovement(opts = {}) {
    const width = Math.max(1, Number(opts.width ?? 1920));
    const height = Math.max(1, Number(opts.height ?? 1080));
    const x = Math.floor(Math.random() * width);
    const y = Math.floor(Math.random() * height);
    await humanDelay(220, { jitter: 0.4, signal: opts.signal });
    return runInputAction(
        `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x}, ${y})`, ['mousemove', String(x), String(y)], opts ); }  async function simulateMouseClick(opts = {}) { await humanDelay(180, { jitter: 0.35, signal: opts.signal }); return runInputAction( '[Native.WinInput]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 45; [Native.WinInput]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)', ['click', '1'], opts ); }  async function simulateTyping(text, opts = {}) { const typoRate = Math.min(0.2, Math.max(0, Number(opts.typoRate ?? 0.04))); const chars = Array.from(String(text)); const nearby = 'asdfghjklqwertyuiopzxcvbnm';  for (let i = 0; i < chars.length; i += 1) { const char = chars[i]; assertNotAborted(opts.signal); await humanDelay(opts.baseDelayMs ?? 95, { jitter: 0.45, pauseChance: 0.06, signal: opts.signal });  if (/[a-zA-Z]/.test(char) && Math.random() < typoRate) { const wrong = nearby[Math.floor(Math.random() * nearby.length)]; await runInputAction( `[System.Windows.Forms.SendKeys]::SendWait('${escapeSendKeys(wrong).replace(/'/g, "''")}')`,
                ['type', '--', wrong],
                opts
            );
            await humanDelay(180, { jitter: 0.3, signal: opts.signal });
            await runInputAction(
                `[System.Windows.Forms.SendKeys]::SendWait('{BS}')`,
                ['key', 'BackSpace'],
                opts
            );
            await humanDelay(110, { jitter: 0.3, signal: opts.signal });
        }

        const escaped = escapeSendKeys(char).replace(/'/g, "''");
        await runInputAction(
            `[System.Windows.Forms.SendKeys]::SendWait('${escaped}')`, ['type', '--', char], opts ); } }  async function simulateScrolling(opts = {}) { const direction = opts.direction \vert{}\vert{} (Math.random() > 0.5 ? 'up' : 'down'); const amount = Math.floor(Math.random() * 80) + 20; await humanDelay(250, { jitter: 0.4, signal: opts.signal }); const delta = direction === 'up' ? amount * 12 : -amount * 12; return runInputAction( `[Native.WinInput]::mouse_event(0x0800, 0, 0, ${delta}, [UIntPtr]::Zero)`,
        ['scroll', direction, String(amount)],
        opts
    );
}

async function simulatePageRefresh(opts = {}) {
    await humanDelay(2000, { jitter: 0.5, pauseChance: 0.2, pauseMs: 1500, signal: opts.signal });
    return runInputAction(
        `[System.Windows.Forms.SendKeys]::SendWait('{F5}')`,
        ['key', 'F5'],
        opts
    );
}

function buildNaturalPrompt(task, context = {}) {
    if (typeof task !== 'string' || !task.trim()) {
        throw new Error('Task prompt must be a non-empty string');
    }
    const parts = [task.trim()];
    if (context.tone) parts.push(`Tone: ${String(context.tone).trim()}.`); if (context.constraints) parts.push(`Constraints: ${String(context.constraints).trim()}.`);
    if (Array.isArray(context.requiredSections) && context.requiredSections.length > 0) {
        parts.push(`Include sections: ${context.requiredSections.join(', ')}.`);
    }
    return parts.join(' ');
}

function validateNaturalResponse(output, opts = {}) {
    const text = String(output || '').trim();
    const minLength = Number(opts.minLength ?? 1);
    const forbidden = Array.isArray(opts.forbiddenPhrases) ? opts.forbiddenPhrases : [];
    const requiredSections = Array.isArray(opts.requiredSections) ? opts.requiredSections : [];

    const missingSections = requiredSections.filter((s) => !text.toLowerCase().includes(String(s).toLowerCase()));
    const matchedForbidden = forbidden.filter((p) => text.toLowerCase().includes(String(p).toLowerCase()));

    return {
        ok: text.length >= minLength && missingSections.length === 0 && matchedForbidden.length === 0,
        length: text.length,
        missingSections,
        matchedForbidden,
    };
}

function parseCliArgs(argv = []) {
    const args = new Set(argv);
    const pullIdx = argv.indexOf('--pull-model');
    const winIdx = argv.indexOf('--window');
    const pullModel = pullIdx !== -1 && pullIdx + 1 < argv.length ? argv[pullIdx + 1] : null;
    const targetWindow = winIdx !== -1 && winIdx + 1 < argv.length ? argv[winIdx + 1] : null;

    let dryRun = true;
    if (args.has('--dry-run')) {
        dryRun = true;
    } else if (args.has('--live')) {
        dryRun = false;
    }

    return {
        dryRun,
        allowOsInput: args.has('--allow-os-input'),
        pullModel,
        targetWindow,
    };
}

async function automate(options = {}) {
    const log = createLogger(options.onEvent);
    const dryRun = options.dryRun !== undefined ? Boolean(options.dryRun) : true;
    const allowOsInput = Boolean(options.allowOsInput);
    const signal = options.signal;

    log('info', 'automation_start', {
        dryRun,
        allowOsInput,
        targetWindow: options.targetWindow || null,
    });

    await humanDelay(300, { jitter: 0.3, signal });
    const testResult = await runCommand(process.execPath, ['test/all.js'], { signal, retries: 0 });
    log('info', 'tests_passed', { summary: testResult.trim().split('\n').slice(0, 3) });

    if (options.pullModel) {
        if (dryRun) {
            log('info', 'dry_run_pull_model', { model: options.pullModel });
        } else {
            const ollamaResult = await runCommand('ollama', ['pull', options.pullModel], {
                signal,
                retries: 2,
                baseDelayMs: 1000,
            });
            log('info', 'model_pulled', { model: options.pullModel, output: ollamaResult.trim() });
        }
    }

    log('info', 'automation_complete', { dryRun });
    return { ok: true, dryRun };
}

if (require.main === module) {
    const cliOpts = parseCliArgs(process.argv.slice(2));
    automate(cliOpts).catch((err) => {
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', error: err.message || String(err) }));
        process.exitCode = 1;
    });
}

module.exports = {
    automate,
    buildNaturalPrompt,
    validateNaturalResponse,
    parseCliArgs,
    createLogger,
    runCommand,
    simulateMouseMovement,
    simulateMouseClick,
    simulateTyping,
    simulateScrolling,
    simulatePageRefresh,
};
