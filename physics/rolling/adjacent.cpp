#include "rims.h"
using namespace rims;
namespace {
void tests() {
  Shape a = {V{.1, .1, -1}, V{.5, .1, -1}, V{}, V{1, 0, 0}, V{0, 1, 0}}, b = a;
  b[0].z = b[1].z = 1;
  auto crossing = check(a, b, closestRim(a), closestRim(b), .071);
  if (!crossing.flag || crossing.unknown || crossing.t != .5)
    throw std::runtime_error("hidden crossing");
  b[0].z = b[1].z = -.072;
  if (check(a, b, closestRim(a), closestRim(b), .071).flag)
    throw std::runtime_error("separated cut");
  // Two nearly coincident fans folded back at the same vertex.
  Frame f{0, {{}, {10, 0, 0}, {0, 10, 0}, {10, 0, .1}, {0, 10, .1}}};
  Row r;
  r.add({0, 1, {0, 1, 2}, {0, 3, 4}, 1}, f, f, 2., .071);
  if (r.beyond != 1 || r.far <= 2. || r.gap >= .071)
    throw std::runtime_error("vertex fan");
  Row edge;
  edge.add({0, 1, {0, 1, 2}, {0, 1, 4}, 2}, f, f, 1., .071);
  if (edge.beyond != 1 || edge.far <= 1.)
    throw std::runtime_error("closed fold");
}
} // namespace
int main(int argc, char **argv) {
  if (argc != 5)
    return 2;
  tests();
  Trajectory data(argv[1]);
  double d = std::stod(argv[3]), radius = std::stod(argv[4]);
  if (!(radius > 0 && d > 0 && std::isfinite(radius + d)))
    return 2;
  std::ifstream input(argv[2], std::ios::binary);
  input.exceptions(std::ios::failbit | std::ios::badbit);
  auto list = cuts(data.mesh);
  array<array<Row, 2>, 19> rows;
  Frame last;
  for (auto &f : data.frames) {
    double t;
    input.read((char *)&t, 8);
    if (t != f.t)
      throw std::runtime_error("time mismatch");
    for (auto &p : f.x) {
      float q[3];
      input.read((char *)q, 12);
      p = {q[0], q[1], q[2]};
      if (!std::isfinite(p.sq()))
        throw std::runtime_error("non-finite");
    }
    if (!last.x.empty())
      for (auto &cut : list)
        rows.at((int)ceil(t))[cut.common - 1].add(cut, last, f, radius, d);
    last = f;
  }
  if (input.peek() != EOF)
    throw std::runtime_error("trailing data");
  std::cout << std::setprecision(12) << "[";
  for (int i = 2; i <= 18; i++) {
    std::cout << "{\"step\":" << i << ",\"radius\":" << radius
              << ",\"corner\":";
    rows[i][0].output();
    std::cout << ",\"hinge\":";
    rows[i][1].output();
    std::cout << "}" << (i == 18 ? "" : ",");
  }
  std::cout << "]\n";
}
