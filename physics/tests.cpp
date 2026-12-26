#include "ccd.h"
#include "hinges.h"
#include "mesh_io.h"
#include <iostream>
using namespace shell;
void expect(bool predicate, const char *why) {
  if (!predicate)
    throw std::runtime_error(why);
}
int main() {
  Hit hit;
  // Two valid frames can have a crossing between them.
  Four vf = {V{0, 0, 1}, V{-1, -1, 0}, V{1, -1, 0}, V{0, 1, 0}};
  auto q = vf;
  q[0].z = -1;
  expect(sweep(vf, q, 1, .071, hit) && !hit.unresolved, "vertex-tunnel");
  expect(hit.lo <= .4645 && hit.hi >= .4645 && hit.hi - hit.lo < 1e-8,
         "VF time of impact");
  q[0].z = .0711;
  expect(!sweep(vf, q, 1, .071, hit), "positive VF clearance");
  q[0].z = .0709;
  expect(sweep(vf, q, 1, .071, hit), "thickness precedes centerline collision");
  Four ee = {V{-2, 0, 0}, V{2, 0, 0}, V{0, -2, 2}, V{0, 2, 2}};
  q = ee;
  q[2].z = q[3].z = -2;
  expect(sweep(ee, q, 2, .071, hit) && !hit.unresolved, "edge tunnel");
  expect(hit.lo <= (2 - .071) / 4 && hit.hi >= (2 - .071) / 4,
         "EE time of impact");
  ee[2] = {-1, 0, .08};
  ee[3] = {3, 0, .08};
  q = ee;
  q[2].x += 4;
  q[3].x += 4;
  expect(!sweep(ee, q, 2, .071, hit), "parallel sliding");
  q = ee;
  q[2].z = q[3].z = -.08;
  expect(sweep(ee, q, 2, .071, hit), "parallel crossing");
  // A narrow collision window away from all regular keyframes.
  vf[0].z = 100;
  q = vf;
  q[0].z = -99999;
  expect(sweep(vf, q, 1, .071, hit) && !hit.unresolved && hit.hi < .001,
         "fast impact");
  q = vf;
  for (auto &x : q)
    x += V{1e3, 1e3, 1e3};
  expect(!sweep(vf, q, 1, .071, hit), "common translation");
  Pose p = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
  Mesh mesh;
  mesh.faces = {{0, 1, 2}};
  mesh.initialize();
  auto end = p;
  end[3].z = -1;
  auto pairs = mesh.pairs(p, end, .071);
  expect(pairs.size() == 1 && pairs[0].ids[0] == 3, "swept broad phase");
  Metric m({0, 1, 2}, p);
  p[1].x = 1.04;
  p[2].y = .95;
  expect(std::abs(m.strain(p) - .05) < 1e-12, "principal strain");
  Four shared = {V{-1, 0, 0}, V{1, 0, 0}, V{0, 1, 0}, V{0, 1, .14}};
  expect(hingeClear(shared, shared, .071), "fillet with room");
  auto folded = shared;
  folded[3].z = -.14;
  expect(!hingeClear(shared, folded, 1e-8),
         "adjacent fold passing through itself");
  folded[3].z = .01;
  expect(!hingeClear(shared, folded, .071) && hingeClear(shared, folded, 1e-8),
         "thin hinge");
  folded[3] = {0, -.9, 0};
  expect(hingeClear(folded, folded, .071), "flat hinge");
  std::cout << "CCD regression checks passed\n";
}
