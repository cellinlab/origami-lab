#include "ccd.h"
#include "hinges.h"
#include "mesh_io.h"
#include <iomanip>
#include <iostream>
using namespace shell;
struct Record {
  int sharp = 0, swaps = 0;
  int intervals = 0, unresolved = 0, collisions = 0;
  long long vf = 0, ee = 0;
  double first = -1, firstNew = -1, shortGap = 1e6, compression = 0,
         extension = 0, peak = -1, dist = 0;
  double strainAt = 0, devAt = 0;
  int face = -1, sampleFace = -1;
  double sampleTime = -1, samplePeak = -1;
};
// F is affine over a time interval and across a material triangle.
// Bound both principal stretches between frames, including compression
// caused by chord interpolation during an otherwise rigid rotation.
using Gradient = array<V, 2>;
void metricBounds(Record &r, const Gradient &a, const Gradient &b, int id,
                  double t, int depth = 0) {
  const auto &[u, v] = a;
  const auto &[x, y] = b;
  double lower = 1, upper = 1;
  auto eigen = [&](double xx, double yy, double xy) {
    double c = (xx + yy) * .5, s = std::hypot((xx - yy) * .5, xy);
    lower = std::min(lower, c - s);
    upper = std::max(upper, c + s);
  };
  eigen(u.sq(), v.sq(), u.dot(v));
  eigen(x.sq(), y.sq(), x.dot(y));
  double base = lower;
  eigen(u.dot(x), v.dot(y), .5 * (u.dot(y) + v.dot(x)));
  if (base - lower > 1e-5 && depth < 8) {
    Gradient mid = {(u + x) * .5, (v + y) * .5};
    metricBounds(r, a, mid, id, t, depth + 1);
    metricBounds(r, mid, b, id, t, depth + 1);
    return;
  }
  r.compression = std::max(r.compression, 1 - sqrt(std::max(0., lower)));
  r.extension = std::max(r.extension, sqrt(upper) - 1);
  auto strain = std::max(r.extension, r.compression);
  if (strain > r.peak) {
    r.peak = strain;
    r.face = id;
    r.strainAt = t;
  }
}
Pose readPose(std::ifstream &file, const Frame &f) {
  double t;
  file.read((char *)&t, 8);
  if (t != f.t)
    throw std::runtime_error("mismatched timestamps");
  Pose p(f.x.size());
  for (auto &v : p) {
    float q[3];
    file.read((char *)q, sizeof(q));
    v = {q[0], q[1], q[2]};
    if (!std::isfinite(v.sq()))
      throw std::runtime_error("non-finite vertex");
  }
  return p;
}
int main(int argc, char **argv) {
  if (argc != 4)
    return 2;
  Trajectory data(argv[1]);
  const double d = std::stod(argv[3]), margin = d + 1e-8;
  if (!std::isfinite(d) || d <= 0 || d > 1)
    return 2;
  const bool raw = std::string(argv[2]) == "reference";
  std::ifstream file;
  if (!raw) {
    file.exceptions(std::ios::badbit | std::ios::failbit);
    file.open(argv[2], std::ios::binary);
  }
  auto &frames = data.frames;
  if (frames.front().t != 1 || frames.back().t != 18)
    return 2;
  auto &mesh = data.mesh;
  const auto hinges = hingesOf(mesh);
  vector<Metric> rest;
  for (auto f : mesh.faces)
    rest.emplace_back(f, frames.front().x);
  array<Record, 19> rows;
  Pose p = raw ? frames[0].x : readPose(file, frames[0]);
  for (int j = 0; j < (int)p.size(); j++)
    if ((p[j] - frames[0].x[j]).norm() > 1e-5)
      throw std::runtime_error("wrong start");
  for (size_t i = 1; i < frames.size(); i++) {
    auto &f = frames[i];
    double t = f.t, s = frames[i - 1].t;
    if (s < ceil(t) - 1)
      throw std::runtime_error("missing step");
    Pose q = raw ? f.x : readPose(file, f);
    auto &r = rows[(int)ceil(t)];
    r.intervals++;
    for (int j = 0; j < (int)q.size(); j++) {
      double dev = (q[j] - f.x[j]).norm();
      if (dev > r.dist) {
        r.dist = dev;
        r.devAt = t;
      }
    }
    for (int j = 0; j < (int)rest.size(); j++) {
      metricBounds(r, rest[j].gradient(p), rest[j].gradient(q), j, t);
      auto observe = [&](const Pose &x, double time) {
        auto val = rest[j].strain(x);
        if (val > r.samplePeak) {
          r.samplePeak = val;
          r.sampleTime = time;
          r.sampleFace = j;
        }
      };
      if (r.intervals == 1)
        observe(p, s);
      observe(q, t);
    }
    if (!raw)
      for (auto ids : hinges) {
        Four a = gather(p, {ids, 2}), b = gather(q, {ids, 2});
        if (!hingeClear(a, b, margin)) {
          r.sharp++;
          if (!hingeClear(a, b, 1e-8))
            r.swaps++;
        }
      }
    for (auto k : mesh.pairs(p, q, margin + .01)) {
      (k.cut == 1 ? r.vf : r.ee)++;
      auto a = gather(p, k), b = gather(q, k);
      auto left = closest(a, k.cut), right = closest(b, k.cut);
      r.shortGap = std::min(r.shortGap, sqrt(std::min(left.d2, right.d2)));
      Hit h;
      if (sweep(a, b, k.cut, left, right, margin, h)) {
        if (h.unresolved)
          r.unresolved++;
        else
          r.collisions++;
        double enter = s + (t - s) * h.hi;
        if (r.first < 0 || r.first > enter)
          r.first = enter;
        if (h.lo > 0 && (r.firstNew < 0 || r.firstNew > enter))
          r.firstNew = enter;
      }
    }
    p = std::move(q);
  }
  if (!raw && file.peek() != EOF)
    return 2;
  bool failed = false;
  std::cout << std::setprecision(11) << "[\n";
  for (int j = 2; j <= 18; j++) {
    auto &r = rows[j];
    if (r.intervals == 0)
      return 2;
    failed |= r.unresolved || r.collisions || r.swaps;
    std::cout << "{\"step\":" << j << ",\"intervals\":" << r.intervals
              << ",\"bendFlags\":" << (raw ? -1 : r.sharp)
              << ",\"hingeUnresolved\":" << (raw ? -1 : r.swaps)
              << ",\"vf\":" << r.vf << ",\"ee\":" << r.ee
              << ",\"hits\":" << r.collisions
              << ",\"uncertain\":" << r.unresolved << ",\"entry\":" << r.first
              << ",\"newEntry\":" << r.firstNew
              << ",\"compressionBound\":" << r.compression
              << ",\"extensionBound\":" << r.extension
              << ",\"peakFace\":" << r.face
              << ",\"peakIntervalEnd\":" << r.strainAt
              << ",\"samplePeak\":" << r.samplePeak
              << ",\"sampleTime\":" << std::setprecision(17) << r.sampleTime
              << std::setprecision(11) << ",\"sampleFace\":" << r.sampleFace
              << ",\"knotGapMm\":"
              << (r.shortGap > margin + .01 ? -1 : r.shortGap)
              << ",\"maxDeviationMm\":" << r.dist
              << ",\"deviationAt\":" << r.devAt << "}" << (j < 18 ? "," : "")
              << "\n";
  }
  std::cout << "]\n";
  return failed ? 1 : 0;
}
