from app.reconciliation.grouping import RawObservation, group_flights
from app.reconciliation.evidence import investigate_field

def row(key, src, value, *, position=2, job_id=1, flight="ZZ-1-AAA-BBB", issues=()):
    return RawObservation(job_id, key, position, src, flight, value,
                          "14:25", "14:25", "14:25", issues)


def investigate(rows, field="sched_dep_time"):
    return investigate_field(group_flights(rows).groups[0], field)
