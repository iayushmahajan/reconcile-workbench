import csv
import io
from app.intake.flights import FLIGHTS_FIELDS

def observation(key="opaque-001", src="source-a", flight="ZZ-1-AAA-BBB", value="08:00"):
    return [key, src, flight, value, "", "Not Available", "09:00 p.m. (Estimated)"]


def csv_bytes(rows=None, header=FLIGHTS_FIELDS):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(header)
    writer.writerows(rows if rows is not None else [observation()])
    return stream.getvalue().encode("utf-8")


def submit(client, content=None):
    response = client.post("/api/v1/flights/uploads", files={
        "file": ("observations.csv", content if content is not None else csv_bytes(), "text/csv"),
    })
    assert response.status_code == 202, response.text
    assert response.headers["location"] == response.json()["status_url"]
    return response.json()["job_id"]
