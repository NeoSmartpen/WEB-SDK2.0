import Dot, { DotTypes } from "../API/Dot";

interface FilterProtocol {
  (dot: Dot): void;
}

const MAX_OWNER = 1024;
const MAX_NOTE_ID = 16384;
const MAX_PAGE_ID = 262143;
const MAX_X = 15070;
const MAX_Y = 8480;

export default class DotFilter {
  useFilter = true;

  delta: number = 10;

  // Moves that are not forwarded yet: dot1 is the previous one, dot2 the one waiting for its next neighbour.
  dot1: Dot | null = null;
  dot2: Dot | null = null;
  // Whether the first move of the stroke has been forwarded.
  started = false;

  listener: FilterProtocol;

  constructor(listener: FilterProtocol) {
    this.listener = listener;
  }

  put = (dot: Dot) => {
    this.filterProcess(dot);
  };
  /**
   * Put dot
   */
  filterProcess = (dot: Dot) => {
    let mdot = dot;
    if (!this.validateCode(mdot)) {
      return;
    }

    if (mdot.dotType == DotTypes.PEN_ERROR || mdot.dotType == DotTypes.PEN_INFO) {
      this.sendDot(mdot);
    } else if (mdot.dotType == DotTypes.PEN_DOWN) {
      // A pen-down carries no coordinates (-1, -1), so it must not take part in the coordinate checks.
      this.reset();
      this.sendDot(mdot);
    } else if (mdot.dotType == DotTypes.PEN_MOVE) {
      if (!this.dot1) {
        this.dot1 = mdot;
        return;
      }
      if (!this.dot2) {
        this.dot2 = mdot;
        return;
      }

      if (!this.started) {
        this.started = this.validateStartDot(this.dot1, this.dot2, mdot);
        if (!this.started) {
          // The first move is noise: check the next one as the start of the stroke.
          this.dot1 = this.dot2;
          this.dot2 = mdot;
          return;
        }
        this.sendDot(this.dot1);
      }

      if (this.validateMiddleDot(this.dot1, this.dot2, mdot)) {
        this.sendDot(this.dot2);
        this.dot1 = this.dot2;
      }
      this.dot2 = mdot;
    } else if (mdot.dotType == DotTypes.PEN_UP) {
      const { dot1, dot2 } = this;
      let last: Dot | null = this.started ? dot1 : null;

      // Short stroke (one or two moves): the first move is still waiting.
      if (dot1 && !this.started && this.validateStartDot(dot1, dot2 ?? dot1, mdot)) {
        this.sendDot(dot1);
        last = dot1;
      }
      if (dot1 && dot2 && this.validateMiddleDot(dot1, dot2, mdot)) {
        this.sendDot(dot2);
        last = dot2;
      }

      // The pen-up must always be delivered. If its position is noise, end the stroke at the last forwarded move.
      if (!last || this.validateEndDot(dot1, dot2 ?? dot1, mdot)) {
        this.sendDot(mdot);
      } else {
        const up = last.Clone();
        up.dotType = DotTypes.PEN_UP;
        this.sendDot(up);
      }
      this.reset();
    }
  };

  reset = () => {
    this.dot1 = null;
    this.dot2 = null;
    this.started = false;
  };

  validateCode = (d: Dot) => {
    if (MAX_NOTE_ID < d.pageInfo.book || MAX_PAGE_ID < d.pageInfo.page) {
      return false;
    }
    return true;
  };

  // ==============================================
  // Use 3 points
  // Directionality and Delta X, Delta Y
  // ==============================================

  validateStartDot = (vd1: Dot, vd2: Dot, vd3: Dot) => {
    let d1 = vd1;
    let d2 = vd2;
    let d3 = vd3;
    if (d1.x > MAX_X || d1.x < 1) {
      return false;
    }

    if (d1.y > MAX_Y || d1.y < 1) {
      return false;
    }
    let d123x = d3.x > d1.x == d2.x > d1.x;
    let d13x = Math.abs(d3.x - d1.x);
    let d12x = Math.abs(d1.x - d2.x);
    if (d123x && d13x > this.delta && d12x > this.delta) {
      return false;
    }
    let d123y = d3.y > d1.y == d2.y > d1.y;
    let d13y = Math.abs(d3.y - d1.y);
    let d12y = Math.abs(d1.y - d2.y);
    if (d123y && d13y > this.delta && d12y > this.delta) {
      return false;
    }
    return true;
  };

  validateMiddleDot = (vd1: Dot, vd2: Dot, vd3: Dot) => {
    let d1 = vd1;
    let d2 = vd2;
    let d3 = vd3;
    if (d2.x > MAX_X || d2.x < 1) {
      return false;
    }

    if (d2.y > MAX_Y || d2.y < 1) {
      return false;
    }

    let d123x = d3.x > d2.x == d1.x > d2.x;
    let d23x = Math.abs(d3.x - d2.x);
    let d12x = Math.abs(d1.x - d2.x);
    if (d123x && d23x > this.delta && d12x > this.delta) {
      return false;
    }

    let d123y = d1.y > d2.y == d3.y > d2.y;
    let d13y = Math.abs(d3.y - d2.y);
    let d12y = Math.abs(d1.y - d2.y);
    if (d123y && d13y > this.delta && d12y > this.delta) {
      return false;
    }
    return true;
  };

  validateEndDot = (vd1: Dot, vd2: Dot, vd3: Dot) => {
    let d1 = vd1;
    let d2 = vd2;
    let d3 = vd3;
    if (d3.x > MAX_X || d3.x < 1) {
      return false;
    }

    if (d3.y > MAX_Y || d3.y < 1) {
      return false;
    }

    if (d3.x > d1.x == d3.x > d2.x && Math.abs(d3.x - d1.x) > this.delta && Math.abs(d3.x - d2.x) > this.delta) {
      return false;
    } else if (d3.y > d1.y == d3.y > d2.y && Math.abs(d3.y - d1.y) > this.delta && Math.abs(d3.y - d2.y) > this.delta) {
      return false;
    }
    return true;
  };

  sendDot = (dot: Dot) => {
    if (this.listener) {
      this.listener(dot);
    }
  };
}
