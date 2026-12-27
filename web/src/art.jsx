import React, { memo } from 'react'
const range = (n) => Array.from({ length: n }, (_, i) => i)
const sample = (n, fn) =>
  range(n + 1)
    .map((i) =>
      fn(i / n)
        .map((v) => v.toFixed(1))
        .join(','),
    )
    .join(' ')
export const swatches = [
  ['#dce5ff', '#2041aa', '#5878f9'],
  ['#ffe3ca', '#a64219', '#ed712b'],
  ['#cfefe6', '#065b58', '#20a089'],
  ['#eae1ff', '#6037a6', '#9568ee'],
  ['#ffdee0', '#af3751', '#eb6982'],
  ['#dcedfb', '#185079', '#379bdc'],
]
export function Mark() {
  return (
    <svg viewBox="0 0 40 40" width="35" height="35" fill="none" aria-hidden="true">
      {range(8).map((i) => (
        <ellipse
          key={i}
          transform={'rotate(' + i * 22.5 + ' 20 20)'}
          cx="20"
          cy="20"
          rx="7"
          ry="18"
          stroke="currentColor"
          strokeWidth="1.7"
        />
      ))}
    </svg>
  )
}
export const Wave = memo(function Wave({ index }) {
  function f(t, u) {
    let x = t * 615 - 40,
      y = u * 177
    const z =
      index === 0
        ? Math.exp(-((t - 0.44) ** 2) * 14) * Math.sin(t * 9.2 - u * 4.15 - 1.25)
        : index === 1
          ? Math.cos(13 * t + u * 5) * Math.exp(-1.4 * t)
          : Math.sin(t * 6 - u * 6) * Math.sin(t * 4)
    return [x + y * 0.68, 161 + u * 110 - t * 74 - 105 * z]
  }
  return (
    <svg aria-hidden="true" className="wave" viewBox="0 0 690 310" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="spectrum">
          <stop stopColor="#6167ff" />
          <stop offset=".35" stopColor="#7ebaff" />
          <stop offset=".61" stopColor="#7ef9ed" />
          <stop offset=".87" stopColor="#69acff" />
          <stop offset="1" stopColor="#8680ff" />
        </linearGradient>
        <linearGradient id="surface" x1=".1" y1=".2" x2=".82" y2="1">
          <stop stopColor="#4b5ae6" />
          <stop offset=".65" stopColor="#1486ca" />
          <stop offset="1" stopColor="#4941e7" />
        </linearGradient>
      </defs>
      {range(139).map((i) => (
        <circle
          key={i}
          cx={(i * 971.15) % 685}
          cy={(i ** 3.47 * 7.4) % 300}
          r={i % 5 === 0 ? 1.45 : 0.8}
          fill="#9fadeb"
          opacity={0.18 + (i % 5) * 0.12}
        />
      ))}
      <g fill="none" stroke="#9eb4ff" opacity=".24" strokeWidth="1">
        {range(12).map((i) => (
          <path key={i} d={'M' + 65 * i + ' 270l-110 -165 M-35 ' + (180 + i * 10) + 'l780 -105'} />
        ))}
      </g>
      {range(55).map((i) => (
        <polyline
          key={i}
          points={sample(125, (t) => f(t, i / 54))}
          stroke="url(#spectrum)"
          strokeWidth={i % 9 === 0 ? 1.7 : 0.94}
          fill="none"
          opacity={0.46 + (0.44 * i) / 54}
        />
      ))}
      {range(59).map((i) => (
        <polyline
          key={i}
          points={sample(50, (u) => f(i / 58, u))}
          stroke="#96beff"
          opacity=".46"
          strokeWidth=".85"
          fill="none"
        />
      ))}
      {[0.32, 0.64, 0.795].map((t, i) => {
        const [x, y] = f(t, 0.18 + 0.28 * i)
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={12} fill="#bdefff" opacity=".17" />
            <circle cx={x} cy={y} r={4} fill="#f8ffff" />
          </g>
        )
      })}
    </svg>
  )
})
export const Art = memo(function Art({ l }) {
  const [bg, d, c] = swatches[l.color] || swatches[0],
    id = l.id
  const curve = (fn, stroke = c, w = 3, k = 0) => (
    <polyline
      key={k}
      points={sample(140, fn)}
      stroke={stroke}
      fill="none"
      strokeWidth={w}
      strokeLinecap="round"
    />
  )
  const dot = (x, y, r = 5, col = d) => <circle cx={x} cy={y} r={r} fill={col} />
  const label = (x, y, s, size = 18) => (
    <text x={x} y={y} fill={d} stroke="none" fontSize={size} fontFamily="Georgia" fontStyle="italic">
      {s}
    </text>
  )
  const grid = (
    <g opacity=".14" strokeWidth=".8">
      {range(21).map((i) => (
        <path key={i} d={'M' + i * 20 + ' 0v200M0 ' + i * 20 + 'h400'} />
      ))}
    </g>
  )
  let art
  if (id === 'trig')
    art = (
      <g>
        {grid}
        <path d="M115 158L287 158 287 29Z" fill={c} fillOpacity=".16" strokeWidth="3" />
        <path d="M271 158v-16h16M152 158q0 -14 -8 -22" strokeWidth="2" />
        {label(167, 148, 'θ')}
        {label(196, 179, '4')}
        {label(296, 99, '3')}
        {label(181, 92, '5')}
      </g>
    )
  else if (id === 'projection')
    art = (
      <g>
        {range(18).map((i) => (
          <path
            key={i}
            d={'M' + (i * 30 - 80) + ' 195l220 -153 M' + (i * 30 - 80) + ' 32l235 162'}
            opacity=".135"
          />
        ))}
        <path d="M36 150L165 61 352 132 226 220Z" fill={c} opacity=".21" />
        <path
          d="M79 145L251 132 251 28Z"
          fill="white"
          fillOpacity=".38"
          strokeWidth="2"
          strokeDasharray="6 6"
        />
        <path
          d="M79 145L250 29m-17 2l17 -2 -7 16M79 145l171 -13 -15 -7m15 7 -13 10"
          strokeWidth="3.8"
          strokeLinejoin="round"
        />
        <path d="M235 133v-16l16 -1M115 143q0 -10 -7 -18" strokeWidth="1.8" />
        {label(116, 131, 'θ')}
        {label(165, 71, 'v', 26)}
        {label(197, 159, 'u', 23)}
        {dot(79, 145)}
        {dot(251, 132, 5, c)}
      </g>
    )
  else if (id === 'motion')
    art = (
      <g>
        {grid}
        <path d="M37 158h326M59 173V22" opacity=".5" strokeWidth="1.6" />
        {range(4).map((i) =>
          curve(
            (t) => [60 + t * 265, 158 - (0.25 - (t - 0.5) ** 2) * (495 - i * 100)],
            i === 0 ? d : c,
            i === 0 ? 2.8 : 1.2,
            i,
          ),
        )}
        {range(9).map((i) => (
          <g key={i}>{dot(60 + (265 * i) / 8, 158 - (0.25 - (i / 8 - 0.5) ** 2) * 495, 4 + (i % 4), c)}</g>
        ))}
        <path d="M125 65l43 -42 -3 14m3 -14 -14 1M194 39v43l6 -10m-6 10 -6 -10" strokeWidth="2" />
        {label(207, 69, 'g', 21)}
        {label(120, 30, 'v₀', 18)}
      </g>
    )
  else if (id === 'normal')
    art = (
      <g>
        {grid}
        {range(48).map((i) => {
          const x = (i - 24) / 7,
            y = Math.exp((-x * x) / 2) * 121
          return (
            <rect
              key={i}
              x={35 + i * 6.8}
              y={155 - y}
              height={y}
              width={6.8}
              stroke="none"
              fill={Math.abs(x) < 1 ? c : d}
              opacity={Math.abs(x) < 1 ? 0.43 : 0.2}
            />
          )
        })}
        {curve((t) => [34 + t * 330, 155 - 122 * Math.exp(-((t - 0.5) ** 2) * 24)], d, 3)}
        <path d="M22 155h356M199 157V21M151 160V79M247 160V79" strokeDasharray="5 4" />
        {label(193, 177, 'μ', 16)}
        {label(237, 176, '+σ', 14)}
        {label(136, 176, '−σ', 14)}
        {dot(199, 33, 4)}
      </g>
    )
  else if (['programming', 'philosophy'].includes(id))
    art = (
      <g>
        {range(4).map((i) => (
          <g key={i}>
            {range(3).map((j) => (
              <g key={j}>
                {i < 3 &&
                  range(3).map((k) => (
                    <path
                      key={k}
                      d={'M' + (78 + i * 78) + ' ' + (44 + j * 50) + 'l78 ' + (k - j) * 50}
                      opacity=".42"
                      strokeWidth="1.6"
                    />
                  ))}
                {dot(78 + i * 78, 44 + j * 50, 11, i % 2 ? c : d)}
                {dot(78 + i * 78, 44 + j * 50, 6, bg)}
              </g>
            ))}
          </g>
        ))}
      </g>
    )
  else if (id === 'biology')
    art = (
      <g>
        {range(2).map((i) => (
          <g key={i} transform={i ? 'translate(400 0) scale(-1 1)' : ''}>
            <path
              d="M183 47C150 10 85 111 99 152Q107 178 175 146Q191 139 183 47"
              fill={c}
              fillOpacity=".25"
              strokeWidth="2"
            />
            <path
              d="M200 18V66L152 111M168 95l-5 -24m5 24 -30 3m14 13 -34 13m34 -13 1 28"
              strokeWidth="5"
              strokeLinecap="round"
            />
            {range(13).map((j) => (
              <path
                key={j}
                d={'M152 112l' + -36 * Math.cos(j * 0.44) + ' ' + 28 * Math.sin(j * 0.44)}
                strokeWidth="1.6"
              />
            ))}
          </g>
        ))}
      </g>
    )
  else if (id === 'sigmoid' || id === 'derivative' || id === 'market' || id === 'stats')
    art = (
      <g>
        {grid}
        <path d="M20 98h360M200 182V10" opacity=".5" />
        {range(12).map((i) =>
          curve(
            (t) => [
              40 + t * 320,
              id === 'sigmoid'
                ? 164 - 134 / (1 + Math.exp(-(t - 0.5) * (4 + i * 1.8)))
                : id === 'derivative'
                  ? 155 - (t - 0.33) ** 2 * 270 - i * 2
                  : 155 - t * 125 + i * 2,
            ],
            i === 8 ? d : c,
            i === 8 ? 3 : 0.9,
            i,
          ),
        )}
        {id === 'market' ? (
          <path d="M50 45l295 130" strokeWidth="3" />
        ) : id === 'stats' ? (
          range(24).map((i) => <g key={i}>{dot(50 + i * 12, 155 - i * 4.5 + Math.sin(18 * i) * 24, 4)}</g>)
        ) : (
          <path d="M128 180L272 14" strokeWidth="2" strokeDasharray="5 4" />
        )}
        {dot(200, 98, 5)}
      </g>
    )
  else
    art = (
      <g>
        {grid}
        {range(32).map((i) =>
          curve(
            (t) => [
              t * 380 + 10,
              99 +
                45 * Math.sin(9 * t + i * 0.09) * (id === 'cycles' ? Math.exp(-t) : 1) +
                22 * Math.sin(13 * t + i / 22),
            ],
            i % 5 === 0 ? d : c,
            i % 5 === 0 ? 2 : 1,
            i,
          ),
        )}
      </g>
    )
  return (
    <svg
      className="art"
      style={{ background: bg }}
      viewBox="0 0 400 195"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      fill="none"
      stroke={d}
    >
      {art}
    </svg>
  )
})
