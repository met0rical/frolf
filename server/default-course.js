// The placeholder course a new install starts with. Everything here can be
// changed in the app under Organise > Course, so there is no need to edit it.
//
// Positions are on a map 1000 units wide and `height` units tall.
// Distances are in metres.
const ft = (n) => n * 0.3048;

const hole = (name, par, feet, tee, bend, basket, comps = {}) => ({
  name, par, distance: ft(feet), tee, bend, basket, ctp: false, ld: false, ...comps,
});

export const defaultCourse = {
  height: 1220,
  holes: [
    hole('First Flight', 3, 245, [500, 1085], [330, 1090], [160, 1010]),
    hole('The Gap', 3, 290, [90, 890], [60, 730], [120, 580]),
    hole('Chain Reaction', 3, 210, [170, 470], [205, 340], [120, 215], { ctp: true }),
    hole('Treetop', 3, 275, [205, 115], [360, 65], [510, 130]),
    hole('Hyzer Hill', 3, 310, [610, 90], [770, 85], [885, 180]),
    hole('Big Arm', 4, 480, [915, 300], [945, 490], [890, 690], { ld: true }),
    hole('Splash Zone', 3, 230, [850, 810], [730, 700], [690, 545], { ctp: true }),
    hole('The Squeeze', 3, 265, [610, 440], [460, 330], [305, 375]),
    hole('Last Putt', 4, 395, [270, 500], [265, 700], [420, 870]),
  ],
  features: [
    { kind: 'water', x: 520, y: 640, size: 105 },
    { kind: 'trees', x: 300, y: 220, size: 70 },
    { kind: 'trees', x: 60, y: 350, size: 55 },
    { kind: 'trees', x: 700, y: 230, size: 95 },
    { kind: 'trees', x: 510, y: 235, size: 48 },
    { kind: 'trees', x: 810, y: 400, size: 65 },
    { kind: 'trees', x: 180, y: 760, size: 62 },
    { kind: 'trees', x: 65, y: 1130, size: 60 },
    { kind: 'trees', x: 270, y: 930, size: 48 },
    { kind: 'trees', x: 620, y: 850, size: 75 },
    { kind: 'trees', x: 940, y: 960, size: 70 },
    { kind: 'trees', x: 385, y: 480, size: 34 },
    { kind: 'trees', x: 60, y: 60, size: 60 },
    { kind: 'clubhouse', x: 680, y: 1075, size: 46 },
    { kind: 'parking', x: 830, y: 1110, size: 40 },
  ],
};
