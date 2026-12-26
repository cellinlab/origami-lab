#include "ccd.h"
#include "hinges.h"
#include "mesh_io.h"
#include <cstdlib>
#include <iomanip>
#include <iostream>
using namespace shell;
namespace {
// Numerical tracking weights, not measured masses.
vector<double> mobility;
struct Constraint {
  Pair ids;
  Weights w;
  V n;
  double gap, lambda = 0;
  double project(Pose &p) {
    const auto &i = ids.ids;
    V r{};
    double l = 0;
    for (int j = 0; j < 4; j++) {
      r += p[i[j]] * w[j];
      l += w[j] * w[j] * mobility[i[j]];
    }
    double miss = gap - n.dot(r), dl = std::max(-lambda, miss / l);
    if (dl != 0) {
      lambda += dl;
      for (int j = 0; j < 4; j++)
        p[i[j]] += n * (w[j] * dl * mobility[i[j]]);
    }
    return miss;
  }
};
struct Membrane : Metric {
  double lambda[3] = {};
  using Metric::Metric;
  void project(Pose &p, double compliance) {
    auto [i, j, k] = f;
    auto [u, v] = gradient(p);
    auto d = [&](int idx, V a, V b, double strain) {
      V gj = a * (1 / w) - b * (skew / h), gk = b * (1 / h),
        gi = (gj + gk) * -1;
      double dl = -(strain + compliance * lambda[idx]) /
                  (gi.sq() * mobility[i] + gj.sq() * mobility[j] +
                   gk.sq() * mobility[k] + compliance);
      lambda[idx] += dl;
      p[i] += gi * (dl * mobility[i]);
      p[j] += gj * (dl * mobility[j]);
      p[k] += gk * (dl * mobility[k]);
    };
    d(0, u, {}, .5 * (u.sq() - 1));
    d(1, {}, v, .5 * (v.sq() - 1));
    d(2, v * .707106781186548, u * .707106781186548,
      .707106781186548 * u.dot(v));
  }
};
V rotate(V x, const Metric &e, const Pose &a, const Pose &b) {
  auto [u, v] = e.gradient(a);
  auto [r, s] = e.gradient(b);
  return r * x.dot(u) + s * x.dot(v) + r.cross(s) * x.dot(u.cross(v));
}
Pose predictor(const vector<Membrane> &elements, const Pose &p, const Pose &a,
               const Pose &b, double retain) {
  Pose y(p.size());
  vector<double> count(p.size());
  for (auto &e : elements) {
    for (int i : e.f) {
      y[i] += rotate(p[i] - a[i], e, a, b);
      count[i]++;
    }
  }
  for (int i = 0; i < (int)p.size(); i++)
    y[i] = b[i] + y[i] * (retain / count[i]);
  return y;
}
void roundPose(Pose &p) {
  for (auto &a : p) {
    a = {(float)a.x, (float)a.y, (float)a.z};
  }
}
struct Solver {
  const Mesh &mesh;
  vector<Membrane> elements;
  double gap;
  int billTip;
  vector<Hinge> hinges;
  Solver(const Mesh &m, const Pose &x, double d)
      : mesh(m), gap(d), hinges(hingesOf(m)) {
    mobility.resize(x.size());
    billTip = std::min_element(x.begin(), x.end(),
                               [](auto a, auto b) { return a.x < b.x; }) -
              x.begin();
    for (auto f : mesh.faces)
      elements.emplace_back(f, x);
  }
  Pose step(const Pose &p, const Pose &a, const Pose &b, double t) {
    for (auto &e : elements)
      for (double &l : e.lambda)
        l = 0;
    auto x = predictor(elements, p, a, b, .70);
    for (int i = 0; i < (int)p.size(); i++) {
      mobility[i] = 1.;
      if (t >= 15.76 && i == billTip) {
        mobility[i] = .015;
        x[i] = b[i];
      }
    }
    vector<Constraint> contacts;
    auto pairs = mesh.pairs(p, x, gap + 0.6);
    Pose bound = x;
    int outer = 0;
    for (; outer < 480; outer++) {
      const double compliance = (t <= 10 ? .0001 : .0008);
      const int iterations = 22;
      for (int s = 0; s < iterations; s++) {
        for (auto &e : elements)
          e.project(x, compliance);
        for (auto &c : contacts)
          c.project(x);
      }
      // Resolve every active crossing against the *last accepted* state.
      // Disallow a change of side even when the proposed endpoint is clear.
      Pose y = x;
      roundPose(y);
      double drift = 0;
      for (int i = 0; i < (int)y.size(); i++)
        drift = std::max(drift, (bound[i] - y[i]).norm());
      if (drift > .29) {
        bound = y;
        pairs = mesh.pairs(p, y, gap + .6);
      }
      int added = 0;
      for (auto pair : pairs) {
        auto f = gather(p, pair), g = gather(y, pair);
        auto left = closest(f, pair.cut), right = closest(g, pair.cut);
        Hit hit;
        const double cushion = gap + .001;
        if (!sweep(f, g, pair.cut, left, right, cushion, hit)) {
          if (right.d2 >= (gap + .002) * (gap + .002))
            continue;
          hit.before = right;
        }
        if (left.d2 <= cushion * cushion)
          throw std::runtime_error("invalid previous frame");
        auto &v = hit.before;
        contacts.push_back({pair, v.w, v.diff.unit(), gap + .005});
        added++;
      }
      // Up to the bird base, reserve a tangent-fillet footprint in
      // each midpoint cross section. Enforcing this simple two-face
      // approximation in multi-ply reverses causes excessive distortion.
      // Continue to audit every hinge in check.cpp, including those steps.
      if (t <= 10)
        for (auto ids : hinges) {
          auto [i, j, k, l] = ids;
          auto a = y[i], b = y[j], c = y[k], d = y[l];
          auto axis = b - a;
          double w = axis.norm();
          axis = axis * (1 / w);
          double u = (c - a).dot(axis), v = (d - a).dot(axis);
          V r = c - a - axis * u, s = d - a - axis * v;
          if (r.dot(s) <= 0)
            continue;
          double hu = r.norm(), hv = s.norm();
          double run =
              .5 * w *
              std::min(hu / std::max(u, w - u), hv / std::max(v, w - v));
          // Gap between section points at the same radial distance.
          // Weights are their barycentric difference, frozen for this
          // iteration.
          V diff = r * (run / hu) - s * (run / hv);
          if (diff.norm() < gap * 1.08 + .0005) {
            double A = run / hu, B = run / hv;
            Weights m = {-A * (1 - u / w) + B * (1 - v / w),
                         -A * u / w + B * v / w, A, -B};
            contacts.push_back({{ids, 2}, m, diff.unit(), gap * 1.08 + .0015});
            added++;
          }
        }
      if (!added) {
        double strain = 0, dx = 0;
        for (auto &e : elements)
          strain = std::max(strain, e.strain(y));
        for (int i = 0; i < (int)y.size(); i++)
          dx = std::max(dx, (b[i] - y[i]).norm());
        fprintf(stdout, "%.10f,%d,%zu,%.9f,%.7f\n", t, outer, contacts.size(),
                strain, dx);
        if (floor(t) == t)
          fprintf(stderr, "t %.9f it %d c %zu strain %.6f deviation %.6f\n", t,
                  outer, contacts.size(), strain, dx);
        return y;
      }
    }
    fprintf(stderr, "failed t %.10f c %zu\n", t, contacts.size());
    throw std::runtime_error("could not separate");
  }
};
} // namespace
int main(int argc, char **argv) {
  if (argc < 4)
    return 2;
  Trajectory input(argv[1]);
  auto &frames = input.frames;
  double gap = std::stod(argv[3]);
  if (!(gap > 0 && gap < .3))
    return 2;
  Solver solver(input.mesh, frames[0].x, gap);
  Pose x = frames[0].x;
  roundPose(x);
  std::ofstream out(argv[2], std::ios::binary);
  out.exceptions(std::ios::badbit | std::ios::failbit);
  auto emit = [&](double t) {
    out.write((char *)&t, 8);
    for (auto a : x) {
      float v[3] = {(float)a.x, (float)a.y, (float)a.z};
      out.write((char *)v, sizeof(v));
    }
  };
  emit(1);
  for (size_t i = 1; i < frames.size(); i++) {
    auto &f = frames[i];
    x = solver.step(x, frames[i - 1].x, f.x, f.t);
    emit(f.t);
  }
}
