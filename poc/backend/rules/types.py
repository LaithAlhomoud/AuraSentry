# rules/types.py
from typing import Tuple

ForkliftDet = Tuple[int, int, int, int, float, int]  # x1,y1,x2,y2,score,tid
PersonDet   = Tuple[int, int, int, int, float, int]  # x1,y1,x2,y2,score,tid