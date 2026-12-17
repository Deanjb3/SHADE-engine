"""R1 regression check using the independently reviewed 200 m windows."""
import unittest
import thermal_prepare as prep


class Review(unittest.TestCase):
    def test_matched_windows(self):
        passes = prep.matched()
        self.assertEqual([p['phase'] for p in passes].count('DAY'), 2)
        self.assertEqual([p['phase'] for p in passes].count('NIGHT'), 7)
        for p in passes:
            grid = prep.observation(p['orbit'])
            for i, location in enumerate([(77.545136, 13.015895), (77.551974, 13.0195691)]):
                total, accepted, expected = p['point_windows']['200'][i]
                count, valid, mean = prep.window(grid, location)
                self.assertEqual((count, valid), (total, accepted))
                self.assertAlmostEqual(mean, expected, places=4)


if __name__ == '__main__':
    unittest.main()
