// Independent of IPC. A swept pair is cleared only by a positive
// separating-axis certificate over its entire linear interval.
#include "body/tree.h"
#include "ccd.h"
#include <fstream>
#include <iostream>
using namespace shell;
int main(int argc, char **argv) {
  if (argc != 4)
    return 2;
  std::ifstream in(argv[1], std::ios::binary);
  in.exceptions(std::ios::failbit | std::ios::badbit);
  auto read = [&](auto &v) { in.read(reinterpret_cast<char *>(&v), sizeof v); };
  int n, m, k;
  read(n);
  read(m);
  read(k);
  int lo = std::stoi(argv[2]), hi = std::stoi(argv[3]);
  const bool known = (n == 104860 && m == 209716 && (k == 228 || k == 60 || k == 1)) ||
                     (n == 73502 && m == 147000) ||
                     (n == 146718 && m == 293432 && k == 84) ||
                     (n == 116729 && m == 233454) ||
                     (n == 244429 && m == 488854) ||
                     (n == 95310 && m == 190616) ||
                     (n == 168429 && m == 336854) ||
                     (n == 3072 && m == 6140 && k == 488);
  if (!known || lo < 0 || hi > k || lo >= hi)
    return 2;
  Mesh mesh;
  mesh.faces.resize(m);
  for (auto &t : mesh.faces) {
    read(t);
    for (auto id : t)
      if (id < 0 || id >= n)
        return 2;
  }
  mesh.initialize();
  auto frame = [&]() {
    Pose p(n);
    for (auto &v : p) {
      array<float, 3> u;
      read(u);
      v = {u[0], u[1], u[2]};
      if (!std::isfinite(v.sq()))
        throw std::runtime_error("non-finite vertex");
    }
    return p;
  };
  in.seekg(12LL * lo * n, std::ios::cur);
  auto a = frame();
  // Deliberately exceed the IPC threshold to leave numerical margin.
  const double gap = (n == 168429 || n == 3072) ? 2.1e-5 : 1.1e-6;
  long long total = 0;
  for (int i = lo; i < hi; i++) {
    auto b = frame();
    long long count = 0;
    nearby(mesh, a, b, gap + 1e-8, [&](Pair p) {
      count++;
      Hit h;
      if (sweep(gather(a, p), gather(b, p), p.cut, gap, h)) {
        std::cerr << "interval " << i << " cut " << p.cut << " t " << h.lo
                  << ".." << h.hi;
        for (int v : p.ids)
          std::cerr << " " << v;
        std::cerr << " unresolved=" << h.unresolved << std::endl;
        throw std::runtime_error("unresolved separation");
      }
    });
    total += count;
    std::cout << i + 1 << " " << count << " clear" << std::endl;
    std::swap(a, b);
  }
  std::cout << "pairs " << total << std::endl;
}
