import unittest

from util import eh_par, limitar


class TestUtil(unittest.TestCase):
    def test_eh_par(self):
        eh_par(4)

    def test_limitar(self):
        limitar(5, 0, 10)
