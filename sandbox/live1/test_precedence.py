from calc_gui import evaluate

cases = {
    "2+3x4": "14",
    "2+3*4": "14",
    "10-6/2": "7",
    "2x3+4x5": "26",
    "8/2/2": "2",
    "-2+5": "3",
    "1.5x2": "3",
    "9-4": "5",
}
for expr, want in cases.items():
    got = evaluate(expr)
    assert got == want, f"{expr}: expected {want}, got {got}"

try:
    evaluate("1/0")
except ZeroDivisionError:
    pass
else:
    raise AssertionError("1/0 should raise ZeroDivisionError")

try:
    evaluate("2+")
except ValueError:
    pass
else:
    raise AssertionError("2+ should raise ValueError")

print("ALL PRECEDENCE TESTS PASSED")
