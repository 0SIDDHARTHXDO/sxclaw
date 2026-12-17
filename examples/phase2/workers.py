# Run with a breakpoint on the line marked below.
import threading

ready = threading.Barrier(13)
release = threading.Event()
totals = [0] * 12


def consolidate(depot_id):
    subtotal = sum((i + depot_id) % 101 for i in range(131072))
    totals[depot_id] = subtotal
    ready.wait()
    release.wait(180)


workers = [threading.Thread(target=consolidate, args=(i,), name=f"Depot-{i:02d}") for i in range(12)]
for worker in workers:
    worker.start()
ready.wait()
grand_total = sum(totals)
print(grand_total)  # pause here
release.set()
for worker in workers:
    worker.join()
