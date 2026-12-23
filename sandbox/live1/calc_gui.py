"""Simple Tkinter calculator GUI.

Uses add() and mul() from calc.py for + and x.
Subtraction and division are implemented in this file.
Standard library only.
"""

import tkinter as tk

from calc import add, mul

# --- Calculator operations -------------------------------------------------

def subtract(a, b):
    return a - b


def divide(a, b):
    if b == 0:
        raise ZeroDivisionError("Cannot divide by zero")
    return a / b


OPERATIONS = {
    "+": add,
    "-": subtract,
    "*": mul,
    "/": divide,
}


def evaluate(expression):
    """Evaluate a simple expression like '2+3*4' (left-to-right, one operator chain).

    Supports digits, decimal point, and the operators + - * /.
    Raises ValueError on bad input and ZeroDivisionError on division by zero.
    """
    expression = expression.replace("x", "*").replace("X", "*").strip()
    if not expression:
        raise ValueError("Empty expression")

    # Tokenize into numbers and operators
    tokens = []
    number = ""
    for ch in expression:
        if ch.isdigit() or ch == ".":
            number += ch
        elif ch in "+-*/":
            if number == "":
                # Allow leading minus (unary minus)
                if ch == "-" and (not tokens or tokens[-1] in "+-*/"):
                    number = "-"
                    continue
                raise ValueError("Invalid expression")
            tokens.append(float(number))
            tokens.append(ch)
            number = ""
        else:
            raise ValueError("Invalid character: " + ch)
    if number == "":
        raise ValueError("Invalid expression")
    tokens.append(float(number))

    # Pass 1: * and / bind tighter. Pass 2: + and -.
    for ops in ("*/", "+-"):
        out = [tokens[0]]
        i = 1
        while i < len(tokens):
            op, operand = tokens[i], tokens[i + 1]
            if op in ops:
                out[-1] = OPERATIONS[op](out[-1], operand)
            else:
                out.extend([op, operand])
            i += 2
        tokens = out
    result = tokens[0]

    # Show integers without .0
    if isinstance(result, float) and result.is_integer():
        return str(int(result))
    return str(round(result, 10))


# --- GUI --------------------------------------------------------------------

class CalculatorGUI:
    def __init__(self, root):
        self.root = root
        root.title("Calculator")
        root.resizable(False, False)

        self.expression = tk.StringVar(value="")

        display = tk.Entry(
            root,
            textvariable=self.expression,
            font=("Segoe UI", 20),
            bd=5,
            relief="ridge",
            justify="right",
            width=18,
            state="readonly",
        )
        display.grid(row=0, column=0, columnspan=4, padx=8, pady=8, sticky="ew")

        buttons = [
            ("7", 1, 0), ("8", 1, 1), ("9", 1, 2), ("/", 1, 3),
            ("4", 2, 0), ("5", 2, 1), ("6", 2, 2), ("x", 2, 3),
            ("1", 3, 0), ("2", 3, 1), ("3", 3, 2), ("-", 3, 3),
            ("0", 4, 0), (".", 4, 1), ("=", 4, 2), ("+", 4, 3),
            ("C", 5, 0),
        ]

        for text, row, col in buttons:
            btn = tk.Button(
                root,
                text=text,
                font=("Segoe UI", 16),
                width=4,
                height=2,
                command=lambda t=text: self.on_button(t),
            )
            if text == "C":
                btn.grid(row=row, column=col, columnspan=4, padx=4, pady=4, sticky="ew")
            else:
                btn.grid(row=row, column=col, padx=4, pady=4)

        # Keyboard bindings
        root.bind("<Key>", self.on_key)
        root.bind("<Return>", lambda e: self.on_button("="))
        root.bind("<BackSpace>", lambda e: self.backspace())
        root.bind("<Escape>", lambda e: self.clear())

        root.focus_set()

    def set_expression(self, value):
        self.expression.set(value)

    def clear(self):
        self.set_expression("")

    def backspace(self):
        self.set_expression(self.expression.get()[:-1])

    def on_button(self, text):
        current = self.expression.get()
        if text == "C":
            self.clear()
        elif text == "=":
            if not current:
                return
            try:
                result = evaluate(current)
                self.set_expression(result)
            except ZeroDivisionError:
                self.set_expression("Error: div by zero")
            except ValueError:
                self.set_expression("Error")
        else:
            self.set_expression(current + text)

    def on_key(self, event):
        ch = event.char
        if ch in "0123456789.+-*/":
            self.on_button("*" if ch == "*" else ch)
        elif ch in ("x", "X"):
            self.on_button("x")
        elif ch in ("=", "\r"):
            self.on_button("=")


def main():
    root = tk.Tk()
    CalculatorGUI(root)
    root.mainloop()


if __name__ == "__main__":
    main()
