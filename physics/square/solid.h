#pragma once
// Shared bounds for a cubic midsurface with a normal thickness coordinate.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <string>
#include <vector>
using std::array;
using std::max;
using std::min;
struct V {
  double x = 0, y = 0, z = 0;
  V operator+(V p) const { return {x + p.x, y + p.y, z + p.z}; }
  V operator-(V p) const { return {x - p.x, y - p.y, z - p.z}; }
  V operator*(double a) const { return {x * a, y * a, z * a}; }
  double dot(V p) const { return x * p.x + y * p.y + z * p.z; }
  double sq() const { return dot(*this); }
  double len() const { return sqrt(sq()); }
  V unit() const {
    if (len() < 1e-6)
      throw std::runtime_error("degenerate tangent");
    return *this * (1 / len());
  }
};
using Net = array<V, 64>; // time, u, v
#ifdef JIN_KAMI
constexpr double half = .036;
#else
constexpr double half = .0355;
#endif
constexpr double root = 1.4142135623730950488, pad = 1e-9;
constexpr double size = 150 / root;
constexpr int axes[] = {16, 4, 1};
int index(int i, int stride) { return (i / stride) % 4; }
Net bezier(const Net &p, int stride) {
  Net out;
  constexpr double B[4][4] = {
      {1, 4, 1, 0}, {0, 4, 2, 0}, {0, 2, 4, 0}, {0, 1, 4, 1}};
  for (int i = 0; i < 64; i++) {
    int r = index(i, stride);
    for (int j = 0; j < 4; j++)
      out[i] = out[i] + p[i + stride * (j - r)] * (B[r][j] / 6);
  }
  return out;
}
// Differentiate one coordinate then elevate degree 2 back to degree 3.
Net diff(const Net &p, int stride, double width) {
  Net out;
  for (int i = 0; i < 64; i++) {
    int j = index(i, stride);
    if (j < 3)
      out[i] = (p[i + stride] - p[i]) * ((3 - j) / width);
    if (j > 0)
      out[i] = out[i] + (p[i] - p[i - stride]) * (j / width);
  }
  return out;
}
void split(const Net &p, int stride, Net &l, Net &r) {
  for (int i = 0; i < 64; i++)
    if (index(i, stride) == 0) {
      V a[4];
      for (int j = 0; j < 4; j++)
        a[j] = p[i + j * stride];
      for (int j = 0; j < 4; j++) {
        l[i + j * stride] = a[0];
        r[i + (3 - j) * stride] = a[3 - j];
        for (int k = 0; k < 3 - j; k++)
          a[k] = (a[k] + a[k + 1]) * .5;
      }
    }
}
double small(double a, double b, double c) {
  return .5 * (a + c - sqrt((a - c) * (a - c) + 4 * b * b));
}
double upper(V a, V b) { return sqrt(-small(-a.sq(), a.dot(b), -b.sq())); }
struct Block {
  Net u, v, uu, uv, vv;
};
#include "metric.h"

#include "clear.h"
#include "support.h"
struct Solid {
  double lo = 1, hi = 1, mid = 1, proj = 1, K = 0;
  bool witness = false;
  int leaves = 0, depth = 0, bad = 0;
  void visit(const Block &z, int level = 0) {
    // A fixed orthonormal test pair bounds every directional derivative
    // on the entire convex hull. It need not be the actual pointwise frame.
    V x, y;
    for (int i = 0; i < 64; i++) {
      x = x + z.u[i];
      y = y + z.v[i];
    }
    V u = x * (1. / 64), v = y * (1. / 64);
    x = x.unit();
    y = (y - x * y.dot(x)).unit();
    double l = 1, h = 1, m = 1, k2 = 0;
    for (int i = 0; i < 64; i++) {
      V a = z.u[i], b = z.v[i];
      l = min(l, small(x.dot(a), .5 * (x.dot(b) + y.dot(a)), y.dot(b)));
      h = max(h, upper(a, b));
      V f = (a - b) * (1 / root), g = (a + b) * (1 / root);
      m = min(m, small(f.x, .5 * (f.y + g.x), g.y));
      k2 = max(k2, z.uu[i].sq() + 2 * z.uv[i].sq() + z.vv[i].sq());
    }
    l -= pad;
    h += pad;
    m -= pad;
    double k = sqrt(k2) + pad;
    double delta = l > 0 ? half * k / l : 1.;
    Limit range{l - delta, h + delta};
    if (range.l < .98 || range.h > 1.02) {
      auto r = metric(z, cross(x, y), u, v, l, k);
      range.l = max(range.l, r.l);
      range.h = min(range.h, r.h);
    }
    bool ok = range.l >= .98 && range.h <= 1.02 && l > 0;
    if (!ok && level < 22 && bad < 20) {
      bool fail = false;
      for (int i : {0, 3, 12, 15, 48, 51, 60, 63})
        if (violates(z, i))
          fail = true;
      witness |= fail;
      double maxChange = -1;
      int dir = 0;
      for (int stride : axes)
        for (int i = 0; i < 64; i++)
          if (index(i, stride) == 0) {
            int j = i + 3 * stride;
            double e = (z.u[i] - z.u[j]).sq() + (z.v[i] - z.v[j]).sq();
            if (e > maxChange) {
              maxChange = e;
              dir = stride;
            }
          }
      if (!fail && maxChange > 1.e-15) {
        Block left, right;
        for (auto ptr :
             {&Block::u, &Block::v, &Block::uu, &Block::uv, &Block::vv})
          split(z.*ptr, dir, left.*ptr, right.*ptr);
        visit(left, level + 1);
        visit(right, level + 1);
        return;
      }
    }
    leaves++;
    depth = max(depth, level);
    if (!ok)
      bad++;
    lo = min(lo, range.l);
    hi = max(hi, range.h);
    proj = min(proj, m);
    K = max(K, k);
    mid = min(mid, l);
  }
};
