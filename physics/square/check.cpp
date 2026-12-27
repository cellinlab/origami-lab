// Verify tensor-product cubic motion directly on the emitted control points.
// No tessellation or finite differences. Spatial units are millimetres.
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
constexpr double half = .0355, root = 1.4142135623730950488, pad = 1e-9;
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
#include "layers.h"
#include "support.h"
struct Result {
  double lo = 1, hi = 1, mid = 1, proj = 1, K = 0, corner = 0, center = 0,
         drift = 0;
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
  // Inside each half-square cell |x| >= |y| has a constant truth
  // value. The remaining branch y=0 can cross a cell diagonally.
  // On such cells enclose BOTH affine extensions, without assuming
  // that the spline itself follows either ideal triangle.
  void deviation(const Net &b, int i, int j, int n, double a, double inc) {
    bool leg = (i < n / 2) != (j < n / 2);
    double sign = i >= n / 2 ? 1 : -1;
    for (int f : {-1, 1}) {
      if (f > 0 && i + j + 2 <= n)
        continue;
      if (f < 0 && i + j >= n)
        continue;
      for (int k = 0; k < 64; k++) {
        double u = i + index(k, 4) / 3., v = j + (k % 4) / 3.;
        double x = (u - v) * size / n, y = (u + v - n) * size / n;
        double r = leg ? sign * x - f * y : 0;
        auto target = [&](double t) {
          double d = sin(t), e = 2 * d / (1 + d * d);
          return V{x - d * e * sign * r, cos(t) * y,
                   d * (size / 2 - f * y) - e * r};
        };
        double t = (k / 16) / 3.;
        V chord = target(a) * (1 - t) + target(a + inc) * t;
        drift = max(drift,
                    (b[k] - chord).len() + size * 11.5 * inc * inc / 8 + pad);
      }
    }
  }
  // Spatial parameter corners are also Bezier control corners, so each
  // special point follows a cubic curve during this whole time interval.
  void track(const Net &b, int i, int j, int n, double a, double inc) {
    auto target = [&](double t) {
      double x = (i - j) * size / n, y = (i + j - n) * size / n, d = sin(t),
             e = 2 * d / (1 + d * d);
      double s = max(0., fabs(x) - fabs(y));
      return V{x - copysign(d * e * s, x), cos(t) * y,
               d * (size / 2 - fabs(y)) - e * s};
    };
    int base = (i == n ? 12 : 0) + (j == n ? 3 : 0);
    double bound = 0;
    for (int k = 0; k < 4; k++) {
      V chord = target(a) * (1 - k / 3.) + target(a + inc) * (k / 3.);
      bound = max(bound, (b[base + 16 * k] - chord).len());
    }
    bool origin = i == n / 2 && j == n / 2;
    double accel = size * (origin ? .5 : (i == j ? 1 : 10.5));
    double &out = origin ? center : corner;
    out = max(out, bound + accel * inc * inc / 8 + pad);
  }
};
int main(int argc, char **argv) {
  const bool guide = argc == 3 && std::string(argv[2]) == "--guide";
  const bool layers =
      guide || (argc == 3 && std::string(argv[2]) == "--layers");
  if (argc != 2 && argc != 4 && !layers)
    return 2;
  regression();
  supportRegression();
  const double residual = argc == 4 ? std::atof(argv[2]) : 0;
  const double cutoff = argc == 4 ? std::atof(argv[3]) : 0;
  std::ifstream in(argv[1], std::ios::binary);
  auto read = [&](auto &x) {
    if (!in.read(reinterpret_cast<char *>(&x), sizeof(x)))
      throw std::runtime_error("short read");
  };
  int32_t magic, n, count;
  double inc;
  read(magic);
  read(n);
  read(count);
  read(inc);
  const bool press = magic == 0x31505153;
  if ((!press && magic != 0x31425153) || n < 4 || n > 128 || n % 2 ||
      count < 2 || count > 200 ||
      !(inc > 0 && inc * (press ? 1 : count) < 1.571))
    throw std::runtime_error("bad control header");
  int m = n + 3;
  double width = 150. / n;
  std::vector<V> controls((count + 1) * m * m);
  for (int t = 0; t <= count; t++)
    for (int i = 0; i < m; i++)
      for (int j = 0; j < m; j++) {
        int32_t x = 0, y = 0, z = 0;
        if (t) {
          read(x);
          read(y);
          read(z);
        }
        V flat = {(i - j) * width / root, (i + j - 2 - n) * width / root, 0};
        controls[(t * m + i) * m + j] =
            flat + V{double(x), double(y), double(z)} * (1. / 4194304);
      }
  if (in.peek() != EOF)
    throw std::runtime_error("extra data");
  auto point = [&](int t, int i, int j) {
    auto p = [&](int s) { return controls[(s * m + i) * m + j]; };
    // The first press pole is the exact terminal net of the fold.
    if (press && t == 0)
      return p(1) * 2 - p(2);
    if (t < 0)
      return p(0) * 2 - p(1);
    if (t > count)
      return p(count) * 2 - p(count - 1);
    return p(t);
  };
  if (layers && (!press || n != 112))
    throw std::runtime_error("layer check requires 112-cell press net");
  StackWindow centre{5, .1, {{26, 32, 20, 26, 1}, {85, 91, 79, 85, -1}}};
  StackWindow side{15,
                   .5,
                   {{31, 39, 14, 22, 1},
                    {72, 80, 18, 26, -1},
                    {86, 94, 31, 40, 1},
                    {90, 98, 73, 81, -1}}};
  StackWindow filled{5,
                     .1,
                     {{26, 32, 20, 26, 1},
                      {78, 83, 26, 29, -1},
                      {82, 87, 29, 34, 1},
                      {85, 91, 79, 85, -1}}};
  constexpr int firstEnd = 2, lastStart = 10;
  if (guide) {
    if (count <= lastStart + 1)
      throw std::runtime_error("short guidance");
    centre.depth = filled.depth = 3;
  }
  bool pass = true;
  const int start = press ? 1 : 0;
  for (int t = start; t < count; t++) {
    const double angle = press ? inc : t * inc, advance = press ? 0. : inc;
    double envelope = 0;
    Result r;
    double extent = 0;
    std::vector<Patch> patches;
    patches.reserve(n * n);
    for (int i = 0; i < n; i++)
      for (int j = 0; j < n; j++) {
        Net b;
        for (int k = 0; k < 64; k++)
          b[k] = point(t + k / 16 - 1, i + index(k, 4), j + k % 4);
        for (int stride : axes)
          b = bezier(b, stride);
        patches.push_back(
            {b, (i + .5) * width, (j + .5) * width, width * .5, width * .5});
        if (layers)
          continue;
        if (press)
          for (const V &p : b)
            envelope = max(envelope, 2 * (fabs(p.y) + half + pad));
        // At the right endpoint the last temporal slice is exact.
        // Bound the entire skin envelope along the unrotated Y axis.
        for (int k = 48; k < 64; k++)
          extent = max(extent, 2 * (fabs(b[k].y) + half + pad));
        r.deviation(b, i, j, n, angle, advance);
        if ((i == 0 || i == n - 1) && (j == 0 || j == n - 1))
          r.track(b, i ? n : 0, j ? n : 0, n, angle, advance);
        if (i == n / 2 && j == n / 2)
          r.track(b, i, j, n, angle, advance);
        Net u = diff(b, 4, width), v = diff(b, 1, width);
        r.visit(
            {u, v, diff(u, 4, width), diff(u, 1, width), diff(v, 1, width)});
      }
    if (layers) {
      if (!guide || t < start + firstEnd)
        centre.check(patches, n, angle, t == start);
      if (guide && t >= start + lastStart)
        filled.check(patches, n, angle, t == start + lastStart);
      side.check(patches, n, angle, t == start);
      if (t == count - 1) {
        printf("[");
        centre.print(0, guide ? firstEnd : count - 1);
        printf(",");
        side.print(0, count - 1);
        if (guide) {
          printf(",");
          filled.print(lastStart, count - 1);
        }
        printf("]\n");
      }
      continue;
    }
    Clearance c;
    bool clear = !r.bad && c.cover(patches, r.mid, r.K);
    Clearance margin;
    bool room = argc == 4 && clear && margin.spacing(patches, residual, cutoff);
    double sep = r.proj > 0 && r.mid > 0
                     ? r.mid - half * r.K * (1 / r.proj + 1 / r.mid)
                     : -1.;
    if (press) {
      double end = 0;
      for (const auto &a : patches)
        endSupport(a.b, 5, end);
      extent = 2 * (end + half + pad);
      printf("{\"envelope\":%.12g,", envelope);
      if (!r.bad && r.lo >= .98) {
        const double rate = Support{1}.bound(patches, width) +
                            Support{-1}.bound(patches, width);
        printf("\"heightRate\":%.12g,", rate);
      }
    } else
      printf("{");
    printf(
        "\"i\":%d,\"cells\":%d,\"depth\":%d,\"unresolved\":%d,\"lower\":%."
        "12g,\"upper\":%.12g,\"projection\":%.12g,\"curvatureBound\":%.12g,"
        "\"tangentMargin\":%.12g,\"corner\":%.12g,\"center\":%.12g,"
        "\"drift\":%.12g,\"clear\":%d,\"radius\":%.12g,\"pairs\":%ld,"
        "\"near\":%ld,\"far\":%ld,\"sub\":%d,\"room\":%d,\"extent\":%.12g}\n",
        t - start, r.leaves, r.depth, r.bad, r.lo, r.hi, r.proj, r.K, sep,
        r.corner, r.center, r.drift, int(clear), c.local, c.pairs, c.near,
        c.far, c.depth, int(room), extent);
    fflush(stdout);
    pass = pass && clear && (argc == 2 || room);
  }
  return pass ? 0 : 1;
}
