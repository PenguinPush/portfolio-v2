import { useEffect, useRef } from 'react';
import Image from 'next/image';

const GRAVITY = 2400;
const AIR_DRAG = 0.1;
const SPIN_DRAG = 4.5 ;
const STRETCH_PER_SPEED = 0.000025;
const STRETCH_PER_SPIN = 0.002;
const STRETCH_PER_IMPACT = 0.00004;
const STRETCH_SMOOTHING = 10;
const BOUNCE = 0.3;
const WALL_FRICTION = 0.5;
const HAT_SIZE = 0.5;
const ASPECT_RATIO = 824 / 1222;
const ANDREW_OFFSET = [-0.05, -0.35];

export default function SantaHat({ portraitRef }) {
  const hatElement = useRef(null);
  const hat = useRef({
    andrewed: true,
    position: null,
    velocity: [0, 0],
    angle: 0,
    spin: 0,
    pointerVelocity: [0, 0],
    smoothVelocity: [0, 0],
    smoothSpin: 0,
    previousVelocity: [0, 0],
    smoothImpact: 0,
  });
  const pointer = useRef(null);
  const previousPointer = useRef(null);
  const grabOffset = useRef(null);

  useEffect(() => {
    let animationFrame;
    let lastTime;

    const step = (time) => {
      animationFrame = requestAnimationFrame(step);
      if (!portraitRef.current) return;
      const deltaTime = Math.min((time - (lastTime ?? time)) / 1000, 1 / 30) || 1 / 60;
      lastTime = time;

      const portraitRect = portraitRef.current.getBoundingClientRect();
      const width = portraitRect.height * HAT_SIZE;
      const height = width * ASPECT_RATIO;
      const state = hat.current;
      const andrewedPosition = [
        portraitRect.left + portraitRect.width * (0.5 + ANDREW_OFFSET[0]),
        portraitRect.top + portraitRect.height * (0.5 + ANDREW_OFFSET[1]),
      ];

      const corners = [
        [0, (-height * 2) / 3.5],
        [-width / 3, height / 5],
        [width / 2.5, height / 5],
      ];
      const hatInertia = (height * height) / 18 + (width * width) / 24;

      const cos = Math.cos(state.angle);
      const sin = Math.sin(state.angle);
      const previousPosition = state.position ?? andrewedPosition;

      if (state.andrewed) {
        state.position = andrewedPosition;
        state.velocity = andrewedPosition.map((coord, i) => (coord - previousPosition[i]) / deltaTime);
      } else if (grabOffset.current && pointer.current) {
        // Held: the grabbed point follows the cursor and the hat swings from it like a pendulum
        const [offsetX, offsetY] = grabOffset.current;
        const armX = offsetX * cos - offsetY * sin;
        const armY = offsetX * sin + offsetY * cos;
        const inertia = hatInertia + armX * armX + armY * armY;
        state.spin += ((-armX * GRAVITY) / inertia) * deltaTime;

        const pointerVelocity = pointer.current.map(
          (coord, i) => (coord - previousPointer.current[i]) / deltaTime,
        );
        const velocityChange = pointerVelocity.map((speed, i) => speed - state.pointerVelocity[i]);
        state.spin += (armX * velocityChange[1] - armY * velocityChange[0]) / inertia;
        state.pointerVelocity = pointerVelocity;
        previousPointer.current = pointer.current;
        state.spin *= Math.exp(-SPIN_DRAG * deltaTime);
        state.angle += state.spin * deltaTime;
        state.position = [pointer.current[0] - armX, pointer.current[1] - armY];

        const cornerX = corners.map(([x, y]) => state.position[0] + x * cos - y * sin);
        const cornerY = corners.map(([x, y]) => state.position[1] + x * sin + y * cos);
        state.position = [
          state.position[0] +
            Math.max(0, -Math.min(...cornerX)) -
            Math.max(0, Math.max(...cornerX) - window.innerWidth),
          state.position[1] +
            Math.max(0, -Math.min(...cornerY)) -
            Math.max(0, Math.max(...cornerY) - window.innerHeight),
        ];
      } else {
        const wallNormals = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        const wallGaps = (point) => [
          point[0],
          window.innerWidth - point[0],
          point[1],
          window.innerHeight - point[1],
        ];
        const contacts = wallNormals.flatMap((normal, wall) =>
          corners.map(([cornerX, cornerY]) => {
            const arm = [cornerX * cos - cornerY * sin, cornerX * sin + cornerY * cos];
            const tangent = [-normal[1], normal[0]];
            const leverNormal = arm[0] * normal[1] - arm[1] * normal[0];
            const leverTangent = arm[0] * tangent[1] - arm[1] * tangent[0];
            const speedIn =
              state.velocity[0] * normal[0] +
              state.velocity[1] * normal[1] +
              state.spin * leverNormal;
            return {
              normal,
              tangent,
              leverNormal,
              leverTangent,
              normalMass: 1 / (1 + (leverNormal * leverNormal) / hatInertia),
              tangentMass: 1 / (1 + (leverTangent * leverTangent) / hatInertia),
              minSpeed:
                -wallGaps([state.position[0] + arm[0], state.position[1] + arm[1]])[wall] /
                deltaTime,
              incomingSpeed: speedIn,
              normalImpulse: 0,
              tangentImpulse: 0,
            };
          }),
        );

        state.velocity[1] += GRAVITY * deltaTime;
        state.velocity = state.velocity.map((speed) => speed * Math.exp(-AIR_DRAG * deltaTime));
        state.spin *= Math.exp(-SPIN_DRAG * deltaTime);

        const push = (impulse, direction, lever) => {
          state.velocity = [
            state.velocity[0] + impulse * direction[0],
            state.velocity[1] + impulse * direction[1],
          ];
          state.spin += (impulse * lever) / hatInertia;
        };
        const solveContacts = () => {
          for (let iteration = 0; iteration < 8; iteration++) {
            contacts.forEach((contact) => {
              const { normal, tangent, leverNormal, leverTangent } = contact;
              const speedIn =
                state.velocity[0] * normal[0] +
                state.velocity[1] * normal[1] +
                state.spin * leverNormal;
              const total = Math.max(
                0,
                contact.normalImpulse + (contact.minSpeed - speedIn) * contact.normalMass,
              );
              push(total - contact.normalImpulse, normal, leverNormal);
              contact.normalImpulse = total;

              const speedAlong =
                state.velocity[0] * tangent[0] +
                state.velocity[1] * tangent[1] +
                state.spin * leverTangent;
              const grip = WALL_FRICTION * contact.normalImpulse;
              const slide = Math.max(
                -grip,
                Math.min(grip, contact.tangentImpulse - speedAlong * contact.tangentMass),
              );
              push(slide - contact.tangentImpulse, tangent, leverTangent);
              contact.tangentImpulse = slide;
            });
          }
        };

        solveContacts();
        contacts.forEach((contact) => {
          if (contact.normalImpulse > 0)
            contact.minSpeed = Math.max(contact.minSpeed, -BOUNCE * contact.incomingSpeed);
        });
        solveContacts();

        state.angle += state.spin * deltaTime;
        state.position = [
          state.position[0] + state.velocity[0] * deltaTime,
          state.position[1] + state.velocity[1] * deltaTime,
        ];
      }

      if (grabOffset.current) {
        const movedVelocity = state.position.map(
          (coord, i) => (coord - previousPosition[i]) / deltaTime,
        );
        state.velocity = state.velocity.map((speed, i) => (speed + movedVelocity[i]) / 2);
      }

      const blend = Math.min(1, STRETCH_SMOOTHING * deltaTime);
      state.smoothVelocity = state.smoothVelocity.map(
        (speed, i) => speed + (state.velocity[i] - speed) * blend,
      );
      const impact = Math.hypot(
        ...state.velocity.map((speed, i) => speed - state.previousVelocity[i]),
      );
      state.previousVelocity = [...state.velocity];
      state.smoothImpact += (impact - state.smoothImpact) * blend;
      state.smoothSpin += (state.spin - state.smoothSpin) * blend;
      const stretch = Math.min(
        MAX_STRETCH,
        Math.hypot(...state.smoothVelocity) * STRETCH_PER_SPEED +
          Math.abs(state.smoothSpin) * STRETCH_PER_SPIN +
          state.smoothImpact * STRETCH_PER_IMPACT,
      );
      const travelAngle = Math.atan2(state.smoothVelocity[1], state.smoothVelocity[0]);

      const element = hatElement.current;
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
      element.style.transformOrigin = '50% 66.67%';
      element.style.transform = `translate(${state.position[0] - width / 2}px, ${state.position[1] - (height * 2) / 3}px) rotate(${travelAngle}rad) scale(${1 + stretch}, ${1 / (1 + stretch)}) rotate(${state.angle - travelAngle}rad)`;
      element.style.visibility = 'visible';
    };

    animationFrame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animationFrame);
      document.body.style.pointerEvents = '';
    };
  }, [portraitRef]);

  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    hat.current.andrewed = false;
    // Disable hover and clicks on everything else while the hat is held
    document.body.style.pointerEvents = 'none';
    pointer.current = [event.clientX, event.clientY];
    previousPointer.current = pointer.current;
    hat.current.pointerVelocity = [0, 0];

    const { position, angle } = hat.current;
    const armX = event.clientX - position[0];
    const armY = event.clientY - position[1];
    grabOffset.current = [
      armX * Math.cos(-angle) - armY * Math.sin(-angle),
      armX * Math.sin(-angle) + armY * Math.cos(-angle),
    ];
  };

  const release = () => {
    grabOffset.current = null;
    document.body.style.pointerEvents = '';
  };

  return (
    <div
      ref={hatElement}
      className="pointer-events-auto fixed top-0 left-0 z-40 cursor-grab touch-none select-none active:cursor-grabbing"
      style={{ visibility: 'hidden' }}
      onPointerDown={onPointerDown}
      onPointerMove={(event) =>
        grabOffset.current && (pointer.current = [event.clientX, event.clientY])
      }
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <Image
        src="/images/props/santa-hat.png"
        alt=""
        width={1222}
        height={824}
        draggable={false}
        className="pointer-events-none h-full w-full"
        aria-hidden="true"
      />
    </div>
  );
}
