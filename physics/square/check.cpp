// Verify tensor-product cubic motion directly on the emitted control points.
// No tessellation or finite differences. Spatial units are millimetres.
#include "layers.h"
struct Result : Solid {
  double corner = 0, center = 0, drift = 0;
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
