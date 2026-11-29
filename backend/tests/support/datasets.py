from support.intake import observation, csv_bytes, submit
from app.services.job_processing import process_job

def dataset(client):
    rows = [observation("one", value="9:22 AM"),
            observation("two", src="source-b", value="9:32 AM"),
            observation("three", flight="ZZ-2-AAA-BBB", value="9:22 AM"),
            observation("four", src="source-b", flight="ZZ-2-AAA-BBB", value="09:22 a.m."),
            observation("ungroupable", flight="")]
    # Other fields are confidently equivalent for the two usable flight groups.
    for row in rows:
        row[4:] = ["14:25", "15:25", "16:25"]
    content = csv_bytes(rows)
    job_id = submit(client, content)
    assert process_job(job_id) == "completed"
    return job_id, content
