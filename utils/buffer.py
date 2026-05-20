import collections
import time

class FrameRing:
    def __init__(self, maxlen=50):
        self.buf = collections.deque(maxlen=maxlen)

    def push(self, frame):
        ts = time.time()
        self.buf.append((ts, frame.copy()))

    def frames(self):
        return list(self.buf)
