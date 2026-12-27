// Use the same whole-volume and separation tests as the square-base path.
// Input consists of decoded 27 or 115 square nets of Cartesian control points,
// time order, three little-endian binary64 values per control, in mm.
#include "../square/solid.h"

int main(int argc, char **argv) {
  if (argc > 2 || (argc == 2 && std::string(argv[1]) != "--whole"))
    return 2;
  static_assert(sizeof(V) == 3 * sizeof(double));
  regression();
  const int n = argc == 2 ? 112 : 24, m = n + 3;
  constexpr double width = 150. / 112;
  std::vector<V> a(m * m), b(m * m);
  auto read = [](auto &p) {
    size_t h = fread(p.data(), 1, p.size() * sizeof(V), stdin);
    if (!h && feof(stdin))
      return false;
    if (h != p.size() * sizeof(V))
      throw std::runtime_error("truncated net");
    for (auto x : p)
      if (!std::isfinite(x.sq()) || x.sq() > 250 * 250)
        throw std::runtime_error("invalid net");
    return true;
  };
  if (!read(a))
    return 2;
  int spans = 0;
  while (read(b)) {
    std::vector<Patch> patches;
    patches.reserve(n * n);
    Solid r;
    for (int i = 0; i < n; i++)
      for (int j = 0; j < n; j++) {
        Net p;
        for (int k = 0; k < 64; k++) {
          int id = (i + index(k, 4)) * m + j + k % 4;
          // Linear interpolation of midsurface poles, elevated to cubic.
          // Unit normals are recomputed on the instantaneous surface.
          double t = (k / 16) / 3.;
          p[k] = a[id] * (1 - t) + b[id] * t;
        }
        for (int stride : {4, 1})
          p = bezier(p, stride);
        patches.push_back(
            {p, (i + .5) * width, (j + .5) * width, width * .5, width * .5});
        Net u = diff(p, 4, width), v = diff(p, 1, width);
        r.visit(
            {u, v, diff(u, 4, width), diff(u, 1, width), diff(v, 1, width)});
      }
    Clearance c, d;
    bool good = c.cover(patches, r.mid, r.K);
    // A center-to-center projection can remain inconclusive between two
    // nearly parallel patches. Retry with two more candidate axes and
    // deeper subdivision, retaining the original gap and local radius.
    if (!good && argc == 2 && r.bad == 0) {
      c = Clearance{};
      c.margin = true;
      good = c.cover(patches, r.mid, r.K);
    }
    bool room = d.spacing(patches, .02, 5);
    printf("%d %d %d %.12g %.12g %d %d %.10g %ld", spans++, r.bad, r.depth,
           r.lo, r.hi, good, room, r.K, c.pairs);
#ifdef JIN_KAMI
    printf(" %d", r.witness);
#endif
    putchar('\n');
    a.swap(b);
  }
  return spans ? 0 : 2;
}
