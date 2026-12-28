// Физика яхты: корпуса, силы и один шаг движения. Общая для тренажёра швартовок
// (dock.html, 2D и 3D) и «Человека за бортом» (mob.html), чтобы лодка везде
// слушалась одинаково. Метры, секунды, ньютоны; x на восток, y на юг, курс psi
// по часовой от +x. Без DOM: проверяется в Node (_dock_check, _mob_check).
(function (global) {
"use strict";
var DEG = Math.PI/180, KN = 0.5144;
var clamp = function(x,a,b){ return x<a?a:(x>b?b:x); };

/* ── корпуса ──
   dragV прикладывается в ДВУХ точках (нос xb / корма xs): так сами собой
   появляются точка вращения, занос кормы в повороте и флюгерность.
   dragR — лишь остаточное (трение); amU/amV/amR — присоединённая масса воды. */
var HULLS = {
  sail: { L:10.5, B:3.4, m:6500, Iz:45000, amU:1.05, amV:1.9, amR:1.2,
    thrustF:3200, thrustR:2400, propWalk:650, rudArm:4.6, Cr:1000, washK:2.2,
    dragU:[60,300], dragV:[800,6000], dragR:[9000,80000], xb:0.30, xs:-0.30,
    windA:11, windOff:1.6, thruster:900, twin:false, vector:false },
  cat:  { L:11.5, B:6.4, m:9000, Iz:110000, amU:1.05, amV:1.5, amR:1.15,
    thrustF:2600, thrustR:2000, propWalk:0, rudArm:5.0, Cr:350, washK:1.4,
    engOff:2.6, dragU:[80,380], dragV:[600,4200], dragR:[14000,115000], xb:0.30, xs:-0.30,
    windA:28, windOff:1.2, thruster:1100, twin:true, vector:false },
  pow:  { L:7.8, B:2.7, m:2800, Iz:12000, amU:1.03, amV:1.35, amR:1.1,
    thrustF:5200, thrustR:3600, propWalk:150, rudArm:3.4, Cr:250, washK:0,
    dragU:[50,240], dragV:[300,2200], dragR:[2200,22000], xb:0.22, xs:-0.36,
    windA:9, windOff:2.2, thruster:0, twin:false, vector:true }
};

/* компас «откуда» → вектор «куда дует» (экран: y вниз) */
function blowVec(dirDeg, spd){
  var a = dirDeg*DEG;
  return { x:-Math.sin(a)*spd, y:Math.cos(a)*spd };
}

function thrustOf(h, t){ return t>=0 ? h.thrustF*t : h.thrustR*t; }

/* силы и интегрирование. env.rain — порывы дождя, env.loads — натяжение концов */
function advance(S, dt, env){
  var h = S.hull;
  // рычаги: плавный спул двигателя, руль — серво
  for (var i=0;i<2;i++) S.thr[i] += clamp(S.thrT[i]-S.thr[i], -2.6*dt, 2.6*dt);
  S.rud += clamp(S.rudT-S.rud, -70*DEG*dt, 70*DEG*dt);

  // В 3D доля быстрых порывов растёт в дождь. Для исходного 2D оставляем
  // прежние амплитуды медленной и быстрой составляющих.
  S.gust += dt;
  var slowAmp=env.rain?0.34:0.22, fastAmp=0.08, dirScale=1;
  if (S.motion){
    fastAmp=S.motion.gust*(env.rain?0.35:0.22);
    slowAmp=S.motion.gust-fastAmp;
    dirScale=S.motion.gust/0.30;
  }
  var wSpd=S.windKn*KN*(1+slowAmp*Math.sin(S.gust*0.33)+fastAmp*Math.sin(S.gust*1.7));
  var wDir=S.windDir+dirScale*(8*Math.sin(S.gust*0.11)+3*Math.sin(S.gust*0.47));
  var wind = blowVec(wDir, Math.max(0,wSpd));
  S.wDirNow = wDir; S.wSpdNow = wSpd/KN;
  var cur  = blowVec(S.curDir, S.curKn*KN);

  var cos=Math.cos(S.psi), sin=Math.sin(S.psi);
  // скорость относительно воды (течение) в связанной СК
  var vwx = (S.u*cos - S.v*sin) - cur.x, vwy = (S.u*sin + S.v*cos) - cur.y;
  var ur =  vwx*cos + vwy*sin, vr = -vwx*sin + vwy*cos;

  S.waterU=ur; // скорость относительно воды для кильватерного следа
  var Fx=0, Fy=0, N=0;

  // тяга
  var eng = h.twin ? [S.thr[0]+S.keyDiff, S.thr[1]-S.keyDiff] : null;
  if (h.twin){
    var TL = thrustOf(h, clamp(eng[0],-1,1)), TR = thrustOf(h, clamp(eng[1],-1,1));
    Fx += TL+TR;
    N  += h.engOff*(TL-TR);
  } else {
    var Tm = thrustOf(h, S.thr[0]);
    if (h.vector){                                   // поворотная колонка
      Fx += Tm*Math.cos(S.rud);
      var Fyv = -Tm*Math.sin(S.rud);
      Fy += Fyv; N += -h.rudArm*Fyv;
    } else Fx += Tm;
    // заброс винта: на заднем ходу корму тянет влево
    if (h.propWalk){
      var pw = S.thr[0]<0 ? -h.propWalk*(-S.thr[0]) : 0.15*h.propWalk*S.thr[0];
      Fy += pw; N += -h.rudArm*pw;
    }
  }

  // руль: поток = ход воды + струя винта (только вперёд).
  // У поворотной колонки washK=0 — перо/колонка рулит только на выбеге.
  // На заднем ходу (обратный поток) перо работает хуже — фактор 0.7.
  var wash = h.twin ? Math.max(S.thr[0]+S.keyDiff,0)+Math.max(S.thr[1]-S.keyDiff,0)
                    : Math.max(S.thr[0],0);
  var flow = ur + h.washK*Math.min(wash,1);
  var Frud = h.Cr * flow*Math.abs(flow) * Math.sin(S.rud);
  if (flow<0) Frud *= 0.7;
  N += h.rudArm*Frud;
  Fy += -0.35*Frud;

  // носовое подруливающее: на ходу быстро теряет эффективность
  if (S.thrusterDir && h.thruster){
    var Ft = h.thruster*S.thrusterDir / (1 + 2*Math.abs(ur));
    Fy += Ft; N += (h.L*0.38)*Ft;
  }

  // ветер (парусность), точка приложения смещена в нос
  var awx = wind.x - (S.u*cos - S.v*sin), awy = wind.y - (S.u*sin + S.v*cos);
  var abx =  awx*cos + awy*sin, aby = -awx*sin + awy*cos;
  var aw = Math.hypot(abx,aby);
  var windForce=0;
  if (aw>0.01){
    var q = 0.613*aw*h.windA;
    Fx += q*0.35*abx; Fy += q*aby;
    windForce = q*aby;
    N  += h.windOff * windForce;
  }

  // гидродинамическое сопротивление (относительно воды).
  // Боковое — в двух точках корпуса: локальный поток v_p = vr + r·x,
  // отсюда честные pivot point, занос кормы и флюгерность.
  Fx += -(h.dragU[0]*ur + h.dragU[1]*ur*Math.abs(ur));
  [h.xb*h.L, h.xs*h.L].forEach(function(xp){
    var vp = vr + S.r*xp;
    var Fp = -(h.dragV[0]/2*vp + h.dragV[1]/2*vp*Math.abs(vp));
    Fy += Fp; N += xp*Fp;
  });
  N  += -(h.dragR[0]*S.r + h.dragR[1]*S.r*Math.abs(S.r));

  if (S.motion){
    var motion=S.motion;
    motion.advance(S,dt,windForce);
    Fx+=motion.fx; Fy+=motion.fy; N+=motion.moment;
  }
  if (S.lines.some(Boolean)){
    var load=env.loads(S);
    Fx+=load.fx; Fy+=load.fy; N+=load.moment;
  }

  // интегрирование (с кориолисовыми членами и присоединённой массой)
  S.u += (Fx/(h.m*h.amU) + S.v*S.r)*dt;
  S.v += (Fy/(h.m*h.amV) - S.u*S.r)*dt;
  S.r += (N/(h.Iz*h.amR))*dt;
  S.psi += S.r*dt;
  S.x += (S.u*Math.cos(S.psi) - S.v*Math.sin(S.psi))*dt;
  S.y += (S.u*Math.sin(S.psi) + S.v*Math.cos(S.psi))*dt;
}

var api = { HULLS:HULLS, KN:KN, DEG:DEG, blowVec:blowVec, thrustOf:thrustOf, advance:advance };
global.BOAT = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
