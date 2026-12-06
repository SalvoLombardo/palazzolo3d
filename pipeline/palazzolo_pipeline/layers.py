"""Ciò che un layer della zona (edifici, strade) consegna al comando `build`."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt


@dataclass(frozen=True, slots=True)
class ZoneLayer:
    """Il GLB di un layer della zona, pronto per la compressione e il manifest."""

    data: bytes  # GLB quantizzato, non ancora compresso
    triangles: int
    #: Le posizioni che la GPU ricostruirà dagli interi: la scatola della zona le contiene.
    positions: npt.NDArray[np.float64]
