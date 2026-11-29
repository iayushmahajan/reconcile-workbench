"""Selected Flights races on a newly owned PostgreSQL container; never pulls images."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
from uuid import uuid4
import psycopg

ROOT = Path(__file__).resolve().parents[1]


def main():
    owner = uuid4().hex
    database = f"reconcile_test_{owner}"
    workspace = Path(tempfile.mkdtemp(prefix="reconcile-postgres-"))
    env = dict(os.environ)
    for key in ("DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"):
        env.pop(key, None)
    def docker(*args):
        return subprocess.check_output(["docker", "--host=unix:///var/run/docker.sock", *args], env=env, text=True, stderr=subprocess.STDOUT).strip()
    container = None
    try:
        docker("image", "inspect", "postgres:16")
        password = secrets.token_hex(24)
        container = docker("run", "--rm", "--pull=never", "-d", "--label", f"reconcile.test-owner={owner}",
                           "--name", f"reconcile-postgres-{owner}", "--tmpfs", "/var/lib/postgresql/data:rw",
                           "-e", f"POSTGRES_DB={database}", "-e", "POSTGRES_USER=reconcile_test",
                           "-e", f"POSTGRES_PASSWORD={password}", "-p", "127.0.0.1::5432", "postgres:16")
        port = docker("port", container, "5432/tcp").rsplit(":", 1)[1]
        dsn = f"postgresql://reconcile_test:{password}@127.0.0.1:{port}/{database}"
        for attempt in range(100):
            try:
                with psycopg.connect(dsn, connect_timeout=1) as connection:
                    assert connection.execute("SELECT current_database()").fetchone()[0] == database
                    assert connection.execute("SELECT count(*) FROM pg_tables WHERE schemaname='public'").fetchone()[0] == 0
                break
            except psycopg.OperationalError:
                if attempt == 99:
                    raise
                time.sleep(0.1)
        assert docker("inspect", "--format", '{{index .Config.Labels "reconcile.test-owner"}}', container) == owner
        url = dsn.replace("postgresql://", "postgresql+psycopg://", 1)
        proof = workspace / "owner.json"
        descriptor = os.open(proof, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(descriptor, "w") as handle:
            json.dump(dict(url=url, database=database, container=container, owner=owner), handle)
        targets = [
            "backend/tests/postgres",
            "backend/tests/reconciliation/test_flight_review_exports.py::test_concurrent_different_decisions_do_not_lose_updates_and_exact_requests_replay",
            "backend/tests/reconciliation/test_flight_review_exports.py::test_review_waits_until_frozen_export_metadata_commits",
            "backend/tests/reconciliation/test_flight_review_exports.py::test_concurrent_export_retries_publish_one_snapshot",
            "backend/tests/reconciliation/test_flight_investigations.py::test_overlapping_requests_share_claim_and_release_database_before_await",
            "backend/tests/reconciliation/test_flight_investigations.py::test_scope_and_slot_database_constraints_and_capacity",
        ]
        test_env = {**env, "RECONCILE_TEST_POSTGRES_URL": url, "RECONCILE_TEST_POSTGRES_PROOF": str(proof), "PYTHONDONTWRITEBYTECODE": "1"}
        with (workspace / "pytest.log").open("w") as log:
            result = subprocess.run([sys.executable, "-m", "pytest", "-p", "no:cacheprovider", "-q", *targets], cwd=ROOT,
                                    env=test_env, stdout=log, stderr=subprocess.STDOUT)
        print((workspace / "pytest.log").read_text())
        return result.returncode
    finally:
        if container:
            assert docker("inspect", "--format", '{{index .Config.Labels "reconcile.test-owner"}}', container) == owner
            try:
                (workspace / "postgres.log").write_text(docker("logs", container))
            finally:
                docker("stop", container)
        print(f"PostgreSQL verification evidence: {workspace}")


if __name__ == "__main__":
    raise SystemExit(main())
