# Calculator GUI Guide

A simple Tkinter calculator that uses `add` and `mul` from `calc.py` for `+` and `x`, and does subtraction and division itself.

## Requirements

- Python 3 (with Tkinter, which is included in standard Python installs)
- The files `calc.py` and `calc_gui.py` in the same folder

## How to start

Open a terminal in this folder and run:

```
python calc_gui.py
```

## How to use

- Click digit buttons (`0`-`9`) and the decimal point `.` to enter numbers.
- Click an operator: `+`, `-`, `x`, or `/`.
- Click `=` to calculate.
- Click `C` to clear the display.
- The display is read-only; use `C` or Backspace to fix input.

### Keyboard shortcuts

- Digits and `.` `+` `-` `*` `/` : type them directly
- `Enter` or `=`: calculate
- `Backspace`: delete the last character
- `Esc`: clear

## Examples

| Input     | Result |
|-----------|--------|
| `2+3=`    | `5`    |
| `4x5=`    | `20`   |
| `9-4=`    | `5`    |
| `8/2=`    | `4`    |
| `2+3x4=`  | `14` (x and / are done before + and -) |
| `10-6/2=` | `7`    |

## Notes

- Division by zero shows `Error: div by zero`; press `C` to continue.
- Operators follow normal precedence: `x` and `/` are done before `+` and `-`, so `2+3x4` gives `14`.
- Integer results are shown without a decimal (e.g. `4`, not `4.0`).

## Known limits and tests

- No parentheses, powers or percentages.
- A minus sign right after another operator is treated as a negative number, so 2+-3 gives -1.
- Results are rounded to 10 decimal places.
- Run the checks with: python test_calc.py and python test_precedence.py (each prints a pass message).

