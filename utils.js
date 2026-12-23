'use strict';

function createAbortError(message = 'Operation aborted') {
    const err = new Error(message);
    err.name = 'AbortError';
    return err;
}

function sleep(ms, signal) {
    const delay = Math.max(0, Number(ms) || 0);
    if (signal && signal.aborted) {
        return Promise.reject(createAbortError());
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(createAbortError());
        };

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
        }, delay);

        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }
    });
}

function randomDelay(minMs, maxMs, signal) {
    const min = Math.max(0, Number(minMs) || 0);
    const max = Math.max(min, Number(maxMs) || min);
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    return sleep(delay, signal);
}

function humanDelay(baseMs = 150, opts = {}) {
    const jitter = Math.max(0, Number(opts.jitter ?? 0.35));
    const pauseChance = Math.min(1, Math.max(0, Number(opts.pauseChance ?? 0.08)));
    const pauseMs = Math.max(0, Number(opts.pauseMs ?? 900));
    const min = Math.max(10, baseMs * (1 - jitter));
    const max = Math.max(min, baseMs * (1 + jitter));
    let delay = min + Math.random() * (max - min);
    if (Math.random() < pauseChance) {
        delay += Math.random() * pauseMs;
    }
    return sleep(Math.round(delay), opts.signal);
}

async function retryWithBackoff(fn, opts = {}) {
    const retries = Math.max(0, Number(opts.retries ?? 2));
    const baseDelayMs = Math.max(50, Number(opts.baseDelayMs ?? 500));
    const maxDelayMs = Math.max(baseDelayMs, Number(opts.maxDelayMs ?? 8000));
    const signal = opts.signal;

    let attempt = 0;
    while (true) {
        if (signal && signal.aborted) {
            throw createAbortError();
        }
        try {
            return await fn(attempt);
        } catch (err) {
            if (err && err.name === 'AbortError') throw err;
            if (attempt >= retries) throw err;
            const exp = Math.min(maxDelayMs, baseDelayMs * (2 ** attempt));
            const jittered = Math.round(exp * (0.5 + Math.random() * 0.5));
            await sleep(jittered, signal);
            attempt += 1;
        }
    }
}

module.exports = { sleep, randomDelay, humanDelay, retryWithBackoff, createAbortError };
