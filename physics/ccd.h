#pragma once
#include "geometry.h"
namespace shell {
// For a linear segment choose n(u)=(1-u)n0+u*n1. Its length never
// exceeds one. Each separation (a_i-b_j).n is a quadratic. If its
// minimum is above the required gap for ALL corner pairs then the
// entire two convex primitives stay apart throughout this segment.
inline bool separated(const Four &a, const Four &b, int cut, V n0, V n1,
                      double gap) {
  for (int i = 0; i < cut; i++)
    for (int j = cut; j < 4; j++) {
      V x = a[i] - a[j], y = b[i] - b[j];
      double l = n0.dot(x) - gap, r = n1.dot(y) - gap;
      if (l <= 0 || r <= 0)
        return false;
      // Bernstein coefficients l, m, r. For m<0 require |m|<sqrt(l*r).
      double mid2 = n0.dot(y) + n1.dot(x) - 2 * gap;
      if (mid2 < 0 && mid2 * mid2 >= 4 * l * r)
        return false;
    }
  return true;
}
struct Hit {
  double lo, hi;
  Closest before, after;
  bool unresolved;
};
inline bool sweep(const Four &a, const Four &b, int cut, const Closest &ca,
                  const Closest &cb, double gap, Hit &h, double lo = 0,
                  double hi = 1, int depth = 0) {
  if (ca.d2 <= gap * gap) {
    h = {lo, lo, ca, ca, false};
    return true;
  }
  if (cb.d2 > gap * gap &&
      separated(a, b, cut, ca.diff.unit(), cb.diff.unit(), gap))
    return false;
  if (depth >= 27) {
    h = {lo, hi, ca, cb, cb.d2 > gap * gap};
    return true;
  }
  Four m;
  for (int j = 0; j < 4; j++)
    m[j] = (a[j] + b[j]) * 0.5;
  auto cm = closest(m, cut);
  double mid = (lo + hi) * .5;
  return sweep(a, m, cut, ca, cm, gap, h, lo, mid, depth + 1) ||
         sweep(m, b, cut, cm, cb, gap, h, mid, hi, depth + 1);
}
inline bool sweep(const Four &a, const Four &b, int cut, double gap, Hit &h) {
  return sweep(a, b, cut, closest(a, cut), closest(b, cut), gap, h);
}
} // namespace shell
