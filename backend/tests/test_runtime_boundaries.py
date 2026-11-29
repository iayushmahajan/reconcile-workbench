"""One owner for static operational/offline dependency guards."""
import ast
from pathlib import Path
import pytest

pytestmark = pytest.mark.no_database


def test_runtime_does_not_import_offline_tools_or_reference_paths():
    root = Path(__file__).resolve().parents[1] / "app"
    for path in root.rglob("*.py"):
        source = path.read_text()
        imports = []
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.ImportFrom):
                imports.append(node.module or "")
            elif isinstance(node, ast.Import):
                imports.extend(alias.name for alias in node.names)
        assert not any("inspect_flights" in name or "evaluate_flights" in name for name in imports), path
        assert "FLIGHTS_BENCHMARK_ROOT" not in source, path
        assert "reference/clean.csv" not in source, path
