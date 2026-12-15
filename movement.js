// SPDX-License-Identifier: GPL-3.0-only
// Offline model of planar movement. All times are ms relative to a click.
// No game telemetry is involved. See MOVEMENT.md for assumptions and sources.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FuzzyMovement = api;
})(globalThis, function () {
  'use strict';
  const round = n => Math.round(n * 1000) / 1000;
  const bound = (x, min, max, fallback) =>
    Number.isFinite(x) && x >= min && x <= max ? x : fallback;
  const keys = ['a','d','w','s'];

  function defaults(game) {
    return game === 'valorant' ?
      {game:'valorant',maxSpeed:5.4,unit:'m/s',threshold:27.5,stopMs:146,reverseMs:138,accelMs:260} :
      {game:'cs2',maxSpeed:215,unit:'u/s',threshold:34};
  }

  function simulate(input, opts = {}) {
    const model = defaults(opts.game);
    const cs = model.game === 'cs2';
    const maxSpeed = bound(opts.maxSpeed, .01, 2000, model.maxSpeed);
    const threshold = bound(opts.threshold, 0, 100, model.threshold);
    const edge = bound(opts.edge, 0, 20, 3);
    const start = opts.start ?? -650, end = opts.end ?? 280;
    const plot = opts.curve !== false;
    const hasWS = input?.w != null || input?.s != null;
    const axes = hasWS ? 'wasd' : 'ad';
    const result = {game:model.game,axes,maxSpeed,threshold,unit:model.unit,
      pct:null,speed:null,stable:null,state:'unknown',enter:null,exit:null,curve:[]};
    if (!input || !Number.isFinite(start) || !Number.isFinite(end) ||
        start >= 0 || end < 0 || start < -10000 || end > 10000) return result;

    // Exact input boundaries prevent losing short pulses between integration steps.
    // Count held intervals so coincident releases and presses are order independent.
    const changes = [];
    const held = [0,0,0,0];
    for (let i = 0; i < (hasWS ? 4 : 2); ++i) {
      const events = input[keys[i]];
      if (!Array.isArray(events)) return result;
      for (const event of events) {
        if (!event || !Number.isFinite(event.down) ||
            !(Number.isFinite(event.up) || event.up === Infinity) || event.up < event.down)
          return result;
        if (event.down >= end || event.up <= start || event.up === event.down) continue;
        if (event.down <= start) held[i]++;
        else changes.push({t:event.down,i,delta:1});
        if (event.up < end) changes.push({t:event.up,i,delta:-1});
      }
    }
    changes.sort((a,b) => a.t-b.t);
    let dx,dy;
    function direction() {
      dx = (held[1]>0) - (held[0]>0);
      dy = (held[2]>0) - (held[3]>0);
      if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
    }
    direction();
    // Velocities are fractions of full speed. Assume a direction already held
    // at the left edge has reached full speed. Short history stays unclassified.
    let vx = dx, vy = dy;
    const stop = bound(opts.stopMs, 20, 1000, model.stopMs);
    const reverse = bound(opts.reverseMs, 20, 1000, model.reverseMs);
    const accel = bound(opts.accelMs, 20, 1000, model.accelMs);
    function advance(dt) {
      const v = Math.sqrt(vx*vx + vy*vy);
      if (cs) {
        // Ground drag followed by acceleration along the normalized wish vector.
        if (v > 0) {
          const scale = Math.max(0, 1 - .0052 * dt * Math.max(v, 80 / maxSpeed) / v);
          vx *= scale; vy *= scale;
        }
        const gain = Math.min(.0055*dt, Math.max(0, 1-vx*dx-vy*dy));
        vx += gain * dx; vy += gain * dy;
        const size = Math.sqrt(vx*vx + vy*vy);
        if (size > 1) { vx /= size; vy /= size; }
      } else {
        // A transparent linear approximation. A held reversal brakes to zero,
        // then accelerates in the new direction instead of remaining stopped.
        if (!dx && !dy) {
          if (v > 0) {
            const scale = Math.max(0, 1 - dt/(stop*v));
            vx *= scale; vy *= scale;
          }
        } else {
          const dot = vx*dx + vy*dy;
          if (dot < 0) {
            const brake = Math.min(dt, -dot*reverse);
            vx += dx * brake/reverse; vy += dy * brake/reverse;
            dt -= brake;
          }
          const x = dx-vx, y = dy-vy;
          const distance = Math.sqrt(x*x + y*y);
          if (distance > 0) {
            const scale = Math.min(1, dt/(accel*distance));
            vx += scale*x; vy += scale*y;
          }
        }
      }
    }

    let t = start, i = 0, lastPct = Math.sqrt(vx*vx + vy*vy)*100;
    let enter = null, nearest = Infinity;
    function interval(exit) {
      const distance = exit !== null && exit < 0 ? -exit : enter !== null && enter > 0 ? enter : 0;
      if (distance < nearest) {
        nearest = distance;
        result.enter = enter === null ? null : round(enter);
        result.exit = exit === null ? null : round(exit);
      }
    }
    if (plot) result.curve.push({t:round(t),pct:round(lastPct)});
    const until = plot ? end : 0;
    while (t < until) {
      if (i < changes.length && changes[i].t <= t) {
        do {
          const c = changes[i++];
          held[c.i] += c.delta;
        } while (i < changes.length && changes[i].t <= t);
        direction();
      }
      const next = Math.min(t+4, t<0 ? 0 : until,
        i<changes.length ? changes[i].t : until);
      advance(next-t);
      const pct = Math.sqrt(vx*vx + vy*vy)*100;
      if (plot) {
        if ((lastPct <= threshold) !== (pct <= threshold)) {
          const cross = t + (next-t) * (threshold-lastPct)/(pct-lastPct);
          if (pct <= threshold) enter = cross;
          else { interval(cross); enter = null; }
        }
        const at = round(next);
        const last = result.curve[result.curve.length-1];
        if (at !== last.t) result.curve.push({t:at,pct:round(pct)});
        else if (next <= 0 || at !== 0) last.pct = round(pct);
      }
      if (next === 0) {
        result.pct = round(pct);
        result.speed = round(pct*maxSpeed/100);
        if (-start >= (cs ? 400 : Math.max(160, stop, reverse, accel))) {
          result.state = Math.abs(pct-threshold) <= edge + 1e-8 ? 'edge' :
            pct < threshold ? 'inside' : 'outside';
          if (result.state !== 'edge') result.stable = pct < threshold;
        }
      }
      t = next; lastPct = pct;
    }
    if (plot && lastPct <= threshold) interval(null);
    return result;
  }
  return Object.freeze({defaults,simulate});
});
