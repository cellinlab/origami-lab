// Independent terminal pose check using row streaming. The spline is clamped
// at the last time pole by linear extrapolation, so only that pole is needed.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <stdexcept>
#include <vector>
using std::max;
using std::min;
struct V {
  double x = 0, y = 0, z = 0;
  V operator+(V p) const { return {x + p.x, y + p.y, z + p.z}; }
  V operator-(V p) const { return {x - p.x, y - p.y, z - p.z}; }
  V operator*(double a) const { return {x * a, y * a, z * a}; }
  V cross(V p) const {
    return {y * p.z - z * p.y, z * p.x - x * p.z, x * p.y - y * p.x};
  }
  double dot(V p) const { return x * p.x + y * p.y + z * p.z; }
  double sq() const { return dot(*this); }
};
struct Basis {
  int i;
  double w[4], d[4];
  Basis(double x, int n) {
    i = min(n - 1, int(x));
    double t = x - i, q = 1 - t;
    w[0] = q * q * q / 6;
    w[1] = (4 - 6 * t * t + 3 * t * t * t) / 6;
    w[2] = (4 - 6 * q * q + 3 * q * q * q) / 6;
    w[3] = t * t * t / 6;
    d[0] = -q * q * .5;
    d[1] = (3 * t - 4) * t * .5;
    d[2] = (4 - 3 * q) * q * .5;
    d[3] = t * t * .5;
  }
};
struct Sample {
  V a, n;
  int i, j;
};
struct Summary {
  double lo = 1, hi = 1;
  int layers = 1;
  // Eigenvalues of the symmetric Gram matrix (squared stretches).
  void inspect(V u, V v, V n) {
    double a = u.sq(), b = v.sq(), c = n.sq(), d = u.dot(v), e = u.dot(n),
           f = v.dot(n);
    double mean = (a + b + c) / 3;
    a -= mean;
    b -= mean;
    c -= mean;
    double p = sqrt((a * a + b * b + c * c + 2 * (d * d + e * e + f * f)) / 6);
    double bound = 2 * p;
    if (mean - bound >= lo && mean + bound <= hi)
      return;
    double det = a * b * c + 2 * d * e * f - a * f * f - b * e * e - c * d * d;
    double angle =
        p > 0 ? acos(max(-1., min(1., det / (2 * p * p * p)))) / 3 : 0;
    lo = min(lo, mean + bound * cos(angle + 2.0943951023931954923));
    hi = max(hi, mean + bound * cos(angle));
  }
  void face(const Sample &a, const Sample &b, const Sample &c, double scale) {
    // Vertices in ascending row-major index. At the vertical edge each
    // neighbor lives on the top skin if it precedes the edge, else bottom.
    const Sample *row[3] = {&a, &b, &c};
    for (int i = 0; i < 3; i++) {
      auto &p = *row[i];
      int j = (i + 1) % 3, k = (i + 2) % 3;
      auto &q = *row[j];
      auto &r = *row[k];
      for (int layer = 0; layer < layers; layer++) {
        auto edge = [&](int t) {
          auto &s = *row[t];
          return s.a - p.a +
                 (s.n - p.n) * (-.0355 + .071 * (layer + int(t < i)) / layers);
        };
        V x = edge(j), y = edge(k);
        int du = q.i - p.i, dv = q.j - p.j, eu = r.i - p.i, ev = r.j - p.j;
        double inv = scale / (du * ev - eu * dv);
        inspect((x * ev - y * dv) * inv, (y * du - x * eu) * inv, p.n);
      }
    }
  }
};
int main(int argc, char **argv) {
  if (argc < 3)
    return 2;
  std::ifstream f(argv[1], std::ios::binary);
  auto read = [&]() {
    int32_t x;
    if (!f.read(reinterpret_cast<char *>(&x), 4))
      throw std::runtime_error("short pole data");
    return x;
  };
  if (read() != 0x31425153)
    return 2;
  int n = read(), count = read(), m = n + 3;
  if (n < 4 || n > 128 || count < 2 || count > 200)
    return 2;
  f.seekg(20 + 12 * (count - 1) * m * m);
  std::vector<V> poles(m * m);
  // Rotate from original x,y into u,v. This orthonormal basis leaves
  // the Gram matrix and the principal stretches unchanged.
  for (int i = 0; i < m; i++)
    for (int j = 0; j < m; j++) {
      double x = read() / 4194304., y = read() / 4194304.,
             z = read() / 4194304.;
      poles[i * m + j] = {(i - 1) * 150. / n + (x + y) / sqrt(2.),
                          (j - 1) * 150. / n + (y - x) / sqrt(2.), z};
    }
  for (int a = 2; a < argc; a++) {
    int N = std::stoi(argv[a]);
    if (N < 2 || N > 8192 || N % 2)
      return 2;
    std::vector<Basis> B;
    for (int i = 0; i <= N; i++)
      B.emplace_back(double(i) * n / N, n);
    std::vector<Sample> prev(N + 1), curr(N + 1);
    Summary stats;
    std::string arg = argv[a];
    if (arg.find('x') != std::string::npos)
      stats.layers = std::stoi(arg.substr(arg.find('x') + 1));
    if (stats.layers <= 0 || stats.layers > 64)
      return 2;
    for (int j = 0; j <= N; j++) {
      for (int i = 0; i <= N; i++) {
        V x, u, v;
        for (int k = 0; k < 4; k++)
          for (int l = 0; l < 4; l++) {
            auto p = poles[(B[i].i + k) * m + B[j].i + l];
            x = x + p * (B[i].w[k] * B[j].w[l]);
            u = u + p * (B[i].d[k] * B[j].w[l]);
            v = v + p * (B[i].w[k] * B[j].d[l]);
          }
        auto nrm = u.cross(v);
        if (nrm.sq() < 1e-12)
          throw std::runtime_error("flat tangent");
        curr[i] = {x, nrm * (1 / sqrt(nrm.sq())), i, j};
        if (!i || !j)
          continue;
        auto &p = prev[i - 1];
        auto &q = prev[i];
        auto &r = curr[i - 1];
        auto &s = curr[i];
        if ((i + j) % 2) {
          stats.face(p, q, r, N / 150.);
          stats.face(q, r, s, N / 150.);
        } else {
          stats.face(p, q, s, N / 150.);
          stats.face(p, r, s, N / 150.);
        }
      }
      prev.swap(curr);
    }
    printf("{\"n\":%d,\"layers\":%d,\"min\":%.12g,\"max\":%.12g}\n", N,
           stats.layers, sqrt(stats.lo), sqrt(stats.hi));
    fflush(stdout);
  }
}
