#include "../square/solid.h"
// Sampled linear-in-thickness strain. Used for proposals only.
constexpr int n = 112, m = n + 3;
struct Basis {
  double s[4], d[4], h[4];
  Basis(double u) {
    double v = 1 - u, p = 150. / n;
    s[0] = v * v * v / 6;
    s[1] = (3 * u * u * u - 6 * u * u + 4) / 6;
    s[2] = (3 * v * v * v - 6 * v * v + 4) / 6;
    s[3] = u * u * u / 6;
    d[0] = -v * v / (2 * p);
    d[1] = (3 * u * u - 4 * u) / (2 * p);
    d[2] = (4 * v - 3 * v * v) / (2 * p);
    d[3] = u * u / (2 * p);
    h[0] = v / (p * p);
    h[1] = (3 * u - 2) / (p * p);
    h[2] = (3 * v - 2) / (p * p);
    h[3] = u / (p * p);
  }
};
struct Row {
  V u, v, e, f, g;
};
Row eval(V *q, const Basis &a, const Basis &b) {
  Row r;
  for (int i = 0; i < 4; i++) {
    V z, w, t;
    for (int j = 0; j < 4; j++) {
      V x = q[i * m + j];
      z = z + x * b.s[j];
      w = w + x * b.d[j];
      t = t + x * b.h[j];
    }
    r.u = r.u + z * a.d[i];
    r.v = r.v + w * a.s[i];
    r.e = r.e + z * a.h[i];
    r.f = r.f + w * a.d[i];
    r.g = r.g + t * a.s[i];
  }
  return r;
}
double approx(const Row &r) {
  V h = cross(r.u, r.v).unit();
  double x = .5 * (r.u.sq() - 1), y = .5 * (r.v.sq() - 1),
         a = .5 * r.u.dot(r.v);
  double limit = 0;
  for (double s : {-half, half}) {
    double p = x + s * r.e.dot(h), q = y + s * r.g.dot(h),
           t = a + s * r.f.dot(h);
    limit = max(limit,
                std::abs(.5 * (p + q)) + sqrt(.25 * (p - q) * (p - q) + t * t));
  }
  return limit;
}
extern "C" void scan(V *q, int sub, double *levels) {
  std::vector<Basis> f;
  for (int k = 0; k <= sub; k++)
    f.emplace_back(k / double(sub));
  for (int i = 0; i <= n * sub; i++) {
    int s = min(i / sub, n - 1);
    for (int j = i; j <= n * sub; j++) {
      int t = min(j / sub, n - 1);
      levels[(n * sub + 1) * i + j] =
          approx(eval(q + m * s + t, f[i - s * sub], f[j - t * sub]));
    }
  }
}
