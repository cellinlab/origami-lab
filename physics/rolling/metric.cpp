#include "metric.h"
namespace {
void tests() {
  // Endpoints are isometries. The linear chord loses nearly 30% at mid-span.
  Pose u = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}},
       x = {{0, 0, 0}, {0, 1, 0}, {-1, 0, 0}};
  Tri f{0, 1, 2};
  Stats s;
  s.visit(State(u, u, f), State(x, u, f));
  if (std::abs(s.compression - (1 - sqrt(.5))) > 1e-5)
    throw std::runtime_error("missed chord");
  Stats v;
  v.visit(State(u, u, f), State(x, x, f));
  if (v.compression > 1e-8 || v.extension > 1e-8)
    throw std::runtime_error("spurious strain");
  // A collapsing paper map must fail even when X and U move identically.
  Pose y = {{0, 0, 0}, {-1, 0, 0}, {0, -1, 0}};
  try {
    v.visit(State(u, u, f), State(y, y, f));
  } catch (const std::runtime_error &) {
    return;
  }
  throw std::runtime_error("missed singularity");
}
} // namespace
int main(int argc, char **argv) {
  if (argc != 4)
    return 2;
  tests();
  Trajectory guide(argv[1]);
  auto &rest = guide.frames.front().x;
  std::ifstream motion(argv[2], std::ios::binary),
      paper(argv[3], std::ios::binary);
  motion.exceptions(std::ios::badbit | std::ios::failbit);
  paper.exceptions(std::ios::badbit | std::ios::failbit);
  array<Stats, 19> rows;
  Pose p, u, q(rest.size()), v(rest.size());
  double previous = 0;
  for (auto &f : guide.frames) {
    double t;
    motion.read((char *)&t, 8);
    if (t != f.t)
      throw std::runtime_error("timestamp");
    for (auto &a : q) {
      float xyz[3];
      motion.read((char *)xyz, 12);
      a = {xyz[0], xyz[1], xyz[2]};
    }
    for (auto &a : v) {
      double xy[2];
      paper.read((char *)xy, 16);
      a = {xy[0], xy[1], 0};
    }
    verifySquare(v, rest);
    verifyBoundary(guide.mesh, rest, v);
    if (!p.empty()) {
      auto &row = rows.at((int)ceil(t));
      for (int i = 0; i < (int)v.size(); i++) {
        row.slide = std::max(
            {row.slide, (v[i] - rest[i]).norm(), (u[i] - rest[i]).norm()});
        row.jump = std::max(row.jump, (v[i] - u[i]).norm());
      }
      for (int i = 0; i < (int)guide.mesh.faces.size(); i++) {
        auto ids = guide.mesh.faces[i];
        State a(p, u, ids), b(q, v, ids);
        if (floor(previous) == previous)
          row.sample(a, previous, i);
        row.sample(b, t, i);
        row.visit(a, b);
      }
    }
    p = q;
    u = v;
    previous = t;
  }
  if (motion.peek() != EOF || paper.peek() != EOF)
    throw std::runtime_error("trailing bytes");
  std::cout << std::setprecision(11) << "[";
  for (int j = 2; j <= 18; j++) {
    auto &r = rows[j];
    std::cout << "{\"step\":" << j << ",\"compressionBound\":" << r.compression
              << ",\"extensionBound\":" << r.extension
              << ",\"minAreaMm2\":" << r.minArea
              << ",\"maxGridShiftMm\":" << r.slide
              << ",\"maxGridStepMm\":" << r.jump << ",\"samplePeak\":" << r.peak
              << ",\"sampleTime\":" << std::setprecision(17) << r.time
              << std::setprecision(11) << ",\"sampleFace\":" << r.face << "}"
              << (j < 18 ? "," : "");
  }
  std::cout << "]\n";
}
