import tkinter as tk
from calc_gui import CalculatorGUI, evaluate

try:
    evaluate("2+-3")
    print("2+-3 accepted")
except ValueError:
    print("2+-3 rejected")

root = tk.Tk()
root.withdraw()
app = CalculatorGUI(root)
for key in "2+3x4":
    app.on_button(key)
app.on_button("=")
print("GUI shows:", app.expression.get())
app.on_button("C")
for key in "1/0":
    app.on_button(key)
app.on_button("=")
print("GUI shows:", app.expression.get())
root.destroy()
