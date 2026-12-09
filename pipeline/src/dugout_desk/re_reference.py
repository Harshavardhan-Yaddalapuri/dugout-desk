REFERENCE_URL = "http://www.tangotiger.net/re24.html"
REFERENCE_WINDOW = "2010-2015"
REFERENCE_NOTE = (
    "Tom Tango, Run Expectancy Matrix, 1950-2015. "
    "Completed innings through the 8th. "
    "http://www.tangotiger.net/re24.html"
)

ERA_VALUES = {
    "2010-2015": [
        [0.481, 0.254, 0.098],
        [0.859, 0.509, 0.224],
        [1.100, 0.664, 0.319],
        [1.437, 0.884, 0.429],
        [1.350, 0.950, 0.353],
        [1.784, 1.130, 0.478],
        [1.964, 1.376, 0.580],
        [2.292, 1.541, 0.752],
    ],
    "1993-2009": [
        [0.547, 0.293, 0.113],
        [0.944, 0.565, 0.245],
        [1.175, 0.723, 0.349],
        [1.562, 0.966, 0.471],
        [1.442, 0.991, 0.388],
        [1.854, 1.216, 0.533],
        [2.053, 1.449, 0.626],
        [2.390, 1.635, 0.815],
    ],
    "1969-1992": [
        [0.477, 0.252, 0.094],
        [0.853, 0.504, 0.216],
        [1.102, 0.678, 0.325],
        [1.476, 0.902, 0.435],
        [1.340, 0.943, 0.373],
        [1.715, 1.149, 0.484],
        [1.967, 1.380, 0.594],
        [2.343, 1.545, 0.752],
    ],
    "1950-1968": [
        [0.476, 0.256, 0.098],
        [0.837, 0.507, 0.216],
        [1.094, 0.680, 0.330],
        [1.472, 0.927, 0.441],
        [1.342, 0.926, 0.378],
        [1.696, 1.151, 0.504],
        [1.977, 1.385, 0.620],
        [2.315, 1.540, 0.747],
    ],
}


def tolerance(bases_state: int, outs: int) -> float:
    vals = [era[bases_state][outs] for era in ERA_VALUES.values()]
    return round(max(vals) - min(vals), 3)


def reference_value(bases_state: int, outs: int) -> float:
    return ERA_VALUES[REFERENCE_WINDOW][bases_state][outs]


def compare_matrix(actual: dict[tuple[int, int], float]) -> list[dict[str, float | int | bool]]:
    rows = []
    for bases_state in range(8):
        for outs in range(3):
            expected = reference_value(bases_state, outs)
            got = actual.get((bases_state, outs))
            if got is None:
                rows.append(
                    {
                        "bases_state": bases_state,
                        "outs": outs,
                        "expected": expected,
                        "actual": None,
                        "diff": None,
                        "tolerance": tolerance(bases_state, outs),
                        "in_tolerance": False,
                    }
                )
                continue
            diff = got - expected
            limit = tolerance(bases_state, outs)
            rows.append(
                {
                    "bases_state": bases_state,
                    "outs": outs,
                    "expected": expected,
                    "actual": got,
                    "diff": diff,
                    "tolerance": limit,
                    "in_tolerance": abs(diff) <= limit + 1e-9,
                }
            )
    return rows
