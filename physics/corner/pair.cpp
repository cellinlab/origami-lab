// The two charts start at different corners, with at least 85 mm
// between them on the original paper. Never use the near-neighbour
// exemption across charts. Use synchronized time in Clearance::pair.
#include "../square/solid.h"
int main() {
  constexpr int n = 24, m = 27;
  double width = 150. / 112;
  std::vector<V> a(2 * m * m), b(2 * m * m);
  auto read = [](auto &v) {
    size_t h = fread(v.data(), 1, sizeof(V) * v.size(), stdin);
    if (!h && feof(stdin))
      return false;
    if (h != sizeof(V) * v.size())
      throw std::runtime_error("short pair net");
    return true;
  };
  if (!read(a))
    return 2;
  int index0 = 0;
  while (read(b)) {
    std::vector<Patch> p;
    std::vector<Box> boxes;
    for (int l = 0; l < 2; l++)
      for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++) {
          Net q;
          for (int k = 0; k < 64; k++) {
            int id = l * m * m + (i + index(k, 4)) * m + j + k % 4;
            double t = (k / 16) / 3.;
            q[k] = a[id] * (1 - t) + b[id] * t;
          }
          q = bezier(bezier(q, 4), 1);
          p.push_back({q, i * width, j * width, width * .5, width * .5});
          boxes.emplace_back(p.back(), p.size() - 1);
        }
    Clearance c;
    c.margin = true;
    c.gap = .071001;
    bool ok = true;
    int ii = -1, jj = -1;
    for (int i = 0; i < n * n && ok; i++)
      for (int j = n * n; j < p.size(); j++) {
        auto &x = boxes[i], &y = boxes[j];
        double h = c.gap;
        if (x.xlo > y.xhi + h || x.ylo > y.yhi + h || x.zlo > y.zhi + h ||
            y.xlo > x.xhi + h || y.ylo > x.yhi + h || y.zlo > x.zhi + h)
          continue;
        if (!c.pair(p[i], p[j])) {
          ok = false;
          ii = i;
          jj = j - n * n;
          break;
        }
      }
    printf("%d %d %d %d\n", index0++, ok, ii, jj);
    a.swap(b);
  }
}
