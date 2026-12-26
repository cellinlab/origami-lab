#include "solve.h"
// Continuation schedule for the 0.071 mm reference trajectory.
int main(int argc, char **argv) {
  if (argc != 6)
    return 2;
  Grid g(argv[1]);
  body::Sheet prior(argv[2]);
  Fit f(g);
  if (g.n != prior.n || g.mesh.faces != prior.mesh.faces)
    throw std::runtime_error("Mesh mismatch");
  auto x = prior.x;
  x.insert(x.end(), prior.rest.begin(), prior.rest.end());
  x.insert(x.end(), prior.d.begin(), prior.d.end());
  std::string phase = argv[3];
  double reach = std::stod(argv[4]);
  f.broad(x);
  f.sliding = phase != "open";
  f.solid = f.sliding && phase != "slide";
  if (phase == "thicken") {
    for (auto [i, j, k] : g.mesh.faces) {
      V n = (x[j] - x[i]).cross(x[k] - x[i]).unit();
      for (int t : {i, j, k})
        x[t + 2 * g.n] += n;
    }
    for (int i = 2 * g.n; i < 3 * g.n; i++)
      x[i] = x[i].unit() * .0355;
  }
  if (phase == "contact" || phase == "refine" || phase == "cover" ||
      phase == "bend" || phase == "smooth" || phase == "restore" ||
      phase == "move" || phase == "bulk" || phase == "polish" ||
      phase == "shear" || phase == "guided") {
    f.project = true;
    f.local = phase != "contact";
    f.areaFloor = .01;
    f.smallArea = .62;
    f.bigArea = 2.5;
    f.areaWeight = .045;
    f.gaugeGoal = 1.05;
    f.jacobian = .24;
  }
  // The last geometric passes first reduce large 3D distortions,
  // then rebalance thickness and finally penalize transverse shear.
  const auto seed = g.seed;
  if (phase == "shear" || phase == "guided") {
    if (phase == "guided") {
      // Preserve the location of the beak pocket during the static solve.
      f.track = .0005;
      g.seed = prior.x;
    }
    f.lengthSpring = .000002;
    f.catchGap = .077;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.volumeWeight = .00008;
    f.lengthWeight = .00008;
    f.upperWeight = .00006;
    f.gaugeGoal = 1.05;
    f.reach = 1.50;
    f.contact = 16;
    f.power = 480000;
    f.target = 1.015;
    f.stiff = .24;
    f.bulk = .0008;
    f.upper = reach;
    f.lower = .38;
    f.flex = .022;
    f.limit = .34;
    f.shear = .00018;
    f.solve(x, 55);
    f.stiff = .52;
    f.contact = 28;
    f.power = 950000;
    f.target = 1.025;
    f.flex = .029;
    f.limit = .335;
    f.shear = .000045;
    f.solve(x, 64);
  } else if (phase == "polish") {
    f.lengthSpring = .000002;
    f.catchGap = .077;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.volumeWeight = .00008;
    f.lengthWeight = .00008;
    f.upperWeight = .00006;
    f.gaugeGoal = 1.05;
    f.reach = 1.50;
    f.contact = 12;
    f.power = 380000;
    f.target = 1.013;
    f.stiff = .17;
    f.bulk = .00046;
    f.upper = reach;
    f.lower = .38;
    f.flex = .021;
    f.limit = .38;
    f.solve(x, 40);
    f.stiff = .34;
    f.contact = 20;
    f.power = 780000;
    f.target = 1.019;
    f.flex = .035;
    f.limit = .34;
    f.solve(x, 60);
  } else if (phase == "bulk") {
    f.lengthSpring = .000002;
    f.catchGap = .077;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.volumeWeight = .001;
    f.lengthWeight = .001;
    f.upperWeight = .001;
    f.gaugeGoal = 1.05;
    f.reach = 1.5;
    f.contact = 10;
    f.power = 220000;
    f.target = 1.006;
    f.stiff = .055;
    f.flex = .006;
    f.limit = .36;
    f.bulk = .001;
    f.solve(x, 34);
    f.bulk = .002;
    f.upper = reach;
    f.lower = .43;
    f.stiff = .095;
    f.contact = 13;
    f.power = 350000;
    f.solve(x, 45);
    f.stiff = .37;
    f.contact = 20;
    f.power = 850000;
    f.lengthWeight = .00012;
    f.upperWeight = .00011;
    f.flex = .019;
    f.limit = .39;
    f.target = 1.022;
    f.solve(x, 55);
  } else if (phase == "open") {

    f.catchGap = .026;
    f.contact = .001;
    f.lim = 1.5;
    f.cap = .00018;
    f.bend = .00005;
    f.fan = .000002;
    f.cone = -.25;
    f.power = 60;
    f.solve(x, 55);
    f.catchGap = .060;
    f.contact = .017;
    f.lim = 1.;
    f.cap = .00085;
    f.bend = .000018;
    f.fan = .000045;
    f.cone = .1;
    f.power = 350;
    f.solve(x, 50);
    f.catchGap = .081;
    f.contact = .35;
    f.lim = .95;
    f.cap = .002;
    f.bend = .00001;
    f.fan = .0004;
    f.cone = .2;
    f.power = 800;
    f.solve(x, 70);
  } else if (phase == "slide") {

    f.catchGap = .060;
    f.contact = .017;
    f.lim = 1.;
    f.cap = .00085;
    f.bend = .000018;
    f.fan = .000045;
    f.cone = .1;
    f.power = 4000;
    f.solve(x, 45);
    f.catchGap = .081;
    f.contact = .35;
    f.lim = .95;
    f.cap = .002;
    f.bend = .00001;
    f.fan = .00024;
    f.cone = .2;
    f.power = 22000;
    f.solve(x, 55);
  } else if (phase == "thicken") {

    f.catchGap = .082;
    f.contact = .35;
    f.lim = .95;
    f.cap = .001;
    f.bend = .000008;
    f.fan = .000015;
    f.cone = .1;
    f.power = 17000;
    f.target = .89;
    f.stiff = .0006;
    f.reach = 1.32;
    f.solve(x, 45);
    f.contact = 1;
    f.power = 42000;
    f.stiff = .004;
    f.target = 1.01;
    f.solve(x, 55);
  } else if (phase == "spread") {
    f.lengthWeight = .48;
    f.upperWeight = .004;
    f.jacobian = .24;
    f.volumeWeight = .004;
    f.catchGap = .087;
    f.contact = 2;
    f.lim = 1.25;
    f.cap = .0005;
    f.bend = .000004;
    f.fan = 0;
    f.power = 74000;
    f.target = 1.012;
    f.stiff = .018;
    f.reach = reach;
    f.solve(x, 85);
    f.contact = 7;
    f.power = 380000;
    f.stiff = .08;
    f.target = 1.012;
    f.solve(x, 75);
  } else if (phase == "relax") {
    f.smallArea = .67;
    f.bigArea = 1.7;
    f.areaWeight = .045;
    f.lengthWeight = .58;
    f.upperWeight = .03;
    f.gaugeGoal = 1.05;
    f.jacobian = .24;
    f.volumeWeight = .004;
    f.catchGap = .09;
    f.contact = .3;
    f.lim = 1.25;
    f.cap = .0005;
    f.bend = .000004;
    f.fan = 0;
    f.power = 20000;
    f.target = 1.012;
    f.stiff = .002;
    f.reach = reach;
    f.solve(x, 45);
    f.contact = 2.5;
    f.power = 110000;
    f.stiff = .013;
    f.target = 1.012;
    f.solve(x, 75);
  } else if (phase == "contact") {
    f.lengthWeight = .13;
    f.upperWeight = .001;
    f.volumeWeight = .001;
    f.catchGap = .08;
    f.contact = .9;
    f.lim = 1.15;
    f.cap = .0002;
    f.bend = .000003;
    f.fan = 0;
    f.power = 95000;
    f.target = 1.018;
    f.stiff = .008;
    f.reach = reach;
    f.solve(x, 45);
    f.contact = 5;
    f.power = 350000;
    f.stiff = .045;
    f.target = 1.025;
    f.solve(x, 55);
  } else if (phase == "refine") {
    f.lengthWeight = .13;
    f.upperWeight = .02;
    f.gaugeGoal = 1.11;
    f.volumeWeight = .001;
    f.catchGap = .079;
    f.contact = 1.5;
    f.lim = 1.15;
    f.cap = .0002;
    f.bend = .000002;
    f.fan = 0;
    f.power = 40000;
    f.target = 1.004;
    f.stiff = .006;
    f.reach = reach;
    f.solve(x, 55);
    f.contact = 7;
    f.power = 270000;
    f.stiff = .028;
    f.target = 1.013;
    f.solve(x, 65);
  } else if (phase == "cover") {
    f.lengthWeight = .035;
    f.upperWeight = .002;
    f.volumeWeight = .001;
    f.lengthSpring = .000002;
    f.catchGap = .079;
    f.contact = 4;
    f.lim = 1.15;
    f.cap = .0002;
    f.bend = .000002;
    f.fan = 0;
    f.power = 165000;
    f.target = 1.022;
    f.stiff = .016;
    f.reach = reach;
    f.solve(x, 40);
    f.contact = 15;
    f.power = 610000;
    f.stiff = .08;
    f.target = 1.021;
    f.solve(x, 55);
  } else if (phase == "bend") {
    f.lengthWeight = .014;
    f.upperWeight = .012;
    f.volumeWeight = .004;
    f.lengthSpring = .000002;
    f.catchGap = .077;
    f.contact = 1.2;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.power = 60000;
    f.target = 1.002;
    f.stiff = .012;
    f.reach = reach;
    f.flex = .00055;
    f.limit = .48;
    f.solve(x, 50);
    f.contact = 4;
    f.power = 175000;
    f.stiff = .024;
    f.target = 1.011;
    f.flex = .004;
    f.limit = .4;
    f.solve(x, 60);
  } else if (phase == "smooth") {
    f.lengthWeight = .003;
    f.upperWeight = .0005;
    f.volumeWeight = .0005;
    f.lengthSpring = .000005;
    f.catchGap = .077;
    f.contact = 6;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.power = 250000;
    f.target = 1.018;
    f.stiff = .058;
    f.reach = reach;
    f.flex = .012;
    f.limit = .36;
    f.solve(x, 55);
    f.contact = 15;
    f.power = 780000;
    f.stiff = .13;
    f.target = 1.027;
    f.flex = .032;
    f.limit = .30;
    f.solve(x, 75);
  } else if (phase == "restore" || phase == "move") {
    f.lengthWeight = .00025;
    f.upperWeight = .00015;
    f.volumeWeight = .0001;
    f.lengthSpring = .000005;
    f.catchGap = .077;
    f.lim = 1.2;
    f.cap = .0001;
    f.bend = .000001;
    f.fan = 0;
    f.reach = reach;
    if (phase == "restore") {
      f.contact = 12;
      f.power = 520000;
      f.target = 1.015;
      f.stiff = .14;
      f.flex = .015;
      f.limit = .41;
      f.solve(x, 58);
      f.contact = 18;
      f.power = 950000;
      f.stiff = .36;
      f.target = 1.022;
      f.flex = .024;
      f.limit = .42;
      f.solve(x, 65);
    } else {
      f.bulk = .0006;
      f.lower = .4;
      f.upper = reach;
      f.shear = .000045;
      f.origin = x;
      f.contact = 24;
      f.power = 500000;
      f.target = 1.032;
      f.stiff = .47;
      f.flex = .012;
      f.limit = .43;
      f.solve(x, 120);
    }
  } else
    throw std::runtime_error("Unknown fitting pass");
  std::copy_n(x.begin(), g.n, prior.x.begin());
  std::copy_n(x.begin() + g.n, g.n, prior.rest.begin());
  std::copy_n(x.begin() + 2 * g.n, g.n, prior.d.begin());
  prior.seed = seed;
  prior.write(argv[5]);
}
