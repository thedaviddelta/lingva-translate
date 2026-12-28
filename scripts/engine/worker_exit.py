

# LibreTranslate starts background threads which can keep retired workers alive.
# This hook runs only after Gunicorn has finished serving and closed the worker.
def worker_exit(server, worker):
    import os
    if worker.pid == os.getpid() and worker.booted and not worker.alive:
        os._exit(0)
