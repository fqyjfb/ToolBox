import React from 'react';
import type { WebHomeTheme } from './webHomeTheme';

interface LanternCanopyProps {
  theme: WebHomeTheme;
}

/** 右上角隐藏式导航 A 的主题背景图案：纯装饰、不拦截点击，两端渐隐，与灵光几何共用主题色板 */
const LanternCanopy: React.FC<LanternCanopyProps> = ({ theme }) => (
  <svg
    className="lf-lanterns__canopy"
    viewBox="0 0 400 44"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <linearGradient id="lc-edge-fade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="400" y2="0">
        <stop offset="0" stopColor="#fff" stopOpacity="0" />
        <stop offset=".21" stopColor="#fff" stopOpacity="1" />
        <stop offset=".925" stopColor="#fff" stopOpacity="1" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <mask id="lc-edge-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="44">
        <rect x="0" y="0" width="400" height="44" fill="url(#lc-edge-fade)" />
      </mask>
    </defs>
    <g mask="url(#lc-edge-mask)">
      {theme === 'lumina' && (
        <>
          <defs>
            <linearGradient id="lc-lumina" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#050f0e" />
              <stop offset="1" stopColor="#0b211b" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-lumina)" d="M0 0H400V10C330 16 280 6 220 14 150 24 90 8 0 20Z" />
          <path
            fill="#12382b"
            opacity=".62"
            d="M0 16 Q28 29 58 18 Q94 30 130 18 Q170 30 210 16 Q248 28 288 16 Q328 28 364 16 Q386 24 400 15 L400 8 Q320 22 220 14 Q110 22 0 18Z"
          />
          <g fill="#194a38" opacity=".72">
            <path d="M100 18c9 4 14 11 10 19-8-3-14-10-10-19Z" />
            <path d="M176 20c8 3 13 10 10 18-8-3-13-10-10-18Z" />
            <path d="M252 17c9 4 14 11 10 19-8-3-14-10-10-19Z" />
            <path d="M328 16c8 3 12 10 9 17-7-3-12-9-9-17Z" />
          </g>
          <g fill="#f6d27a" opacity=".55">
            <circle cx="122" cy="26" r="1.4" />
            <circle cx="198" cy="28" r="1.1" />
            <circle cx="274" cy="24" r="1.5" />
            <circle cx="342" cy="26" r="1.2" />
          </g>
        </>
      )}

      {theme === 'snowmirror' && (
        <>
          <defs>
            <linearGradient id="lc-snowmirror" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#e8f4ff" />
              <stop offset="1" stopColor="#9cc4e2" />
            </linearGradient>
          </defs>
          <path
            fill="url(#lc-snowmirror)"
            d="M0 0H400V11C344 21 300 9 240 17C180 25 120 11 60 19C30 23 12 19 0 17Z"
          />
          <path
            fill="none"
            stroke="#1d3556"
            strokeOpacity=".28"
            strokeWidth="1.5"
            d="M0 18C30 23 60 19 120 12C180 25 240 17 300 10C344 21 380 14 400 11"
          />
          <g fill="#cbe6f9" opacity=".8">
            <path d="M104 15l4 14 4-13Z" />
            <path d="M180 14l3 16 4-15Z" />
            <path d="M256 17l4 13 4-14Z" />
            <path d="M332 13l3 15 4-14Z" />
          </g>
          <g fill="#ffffff" opacity=".7">
            <circle cx="140" cy="23" r="1.2" />
            <circle cx="216" cy="24" r="1.4" />
            <circle cx="292" cy="22" r="1.1" />
            <circle cx="360" cy="24" r="1.3" />
          </g>
        </>
      )}

      {theme === 'daybreak' && (
        <>
          <defs>
            <linearGradient id="lc-daybreak" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1a1220" />
              <stop offset=".55" stopColor="#6e3f52" />
              <stop offset="1" stopColor="#e8a46a" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-daybreak)" d="M0 0H400V10C330 16 280 7 220 14C150 22 90 8 0 18Z" />
          <g fill="#ffe2ad" opacity=".18">
            <path d="M196 12l-30 26h12l24-25Z" />
            <path d="M205 12l-8 30h10l6-29Z" />
            <path d="M214 13l14 27h10l-18-27Z" />
          </g>
          <path
            fill="#ffc978"
            opacity=".30"
            d="M0 14Q32 26 64 16Q100 28 136 16Q174 27 212 15Q250 27 288 15Q330 26 366 15Q386 21 400 14L400 9Q320 17 220 13Q110 20 0 15Z"
          />
          <g fill="#fff0d0" opacity=".55">
            <circle cx="110" cy="24" r="1.1" />
            <circle cx="164" cy="22" r="1.3" />
            <circle cx="272" cy="24" r="1.1" />
            <circle cx="350" cy="22" r="1.2" />
          </g>
        </>
      )}

      {theme === 'seawatch' && (
        <>
          <defs>
            <linearGradient id="lc-seawatch" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0b2231" />
              <stop offset="1" stopColor="#2b6576" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-seawatch)" d="M0 0H400V13C330 20 280 8 220 16C150 24 90 10 0 18Z" />
          <path
            fill="#5ea8b4"
            opacity=".52"
            d="M0 14C60 6 110 22 170 14C230 6 280 22 340 14C370 10 390 14 400 12V8C330 16 280 6 220 14C150 22 90 8 0 16Z"
          />
          <path
            fill="none"
            stroke="#d4efec"
            strokeOpacity=".42"
            strokeWidth="1"
            d="M0 16C60 8 110 24 170 16C230 8 280 24 340 16C370 12 390 16 400 14"
          />
          <g fill="none" stroke="#e8f6f4" strokeOpacity=".5" strokeWidth="1">
            <path d="M124 29q4-3 8 0q4-3 8 0" />
            <path d="M296 26q3-2.5 6 0q3-2.5 6 0" />
          </g>
        </>
      )}

      {theme === 'voyage' && (
        <>
          <defs>
            <linearGradient id="lc-voyage" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#050813" />
              <stop offset="1" stopColor="#142a52" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-voyage)" d="M0 0H400V11C330 17 280 7 220 14C150 22 90 8 0 17Z" />
          <ellipse cx="200" cy="4" rx="186" ry="24" fill="none" stroke="#7ab8ff" strokeOpacity=".34" strokeWidth="1.2" transform="rotate(-5 200 4)" />
          <ellipse cx="200" cy="8" rx="150" ry="17" fill="none" stroke="#ffd49a" strokeOpacity=".18" strokeWidth=".9" transform="rotate(4 200 8)" />
          <g fill="#dbeaff" opacity=".72">
            <circle cx="108" cy="23" r="1.2" />
            <circle cx="152" cy="27" r="1" />
            <circle cx="202" cy="23" r="1.4" />
            <circle cx="262" cy="26" r="1.1" />
            <circle cx="320" cy="22" r="1.3" />
            <circle cx="360" cy="28" r="1" />
          </g>
          <path fill="#fff2d8" opacity=".7" d="M282 16l1.4 4 4 1.4-4 1.4-1.4 4-1.4-4-4-1.4 4-1.4Z" />
        </>
      )}

      {theme === 'storm' && (
        <>
          <defs>
            <linearGradient id="lc-storm" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#070d15" />
              <stop offset="1" stopColor="#1c3246" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-storm)" d="M0 0H400V11C330 18 280 7 220 15C150 23 90 9 0 18Z" />
          <path
            fill="#263f57"
            opacity=".68"
            d="M0 14Q28 6 56 14Q88 5 120 15Q156 6 190 15Q226 5 260 14Q296 6 330 15Q366 7 400 14V20Q360 28 320 20Q280 28 240 20Q200 28 160 20Q120 28 80 20Q40 28 0 20Z"
          />
          <path fill="#a8e4ff" opacity=".5" d="M252 15l-8 12h7l-5 12 15-17h-7l6-7Z" />
          <g stroke="#9fd8ff" strokeOpacity=".32" strokeWidth="1">
            <path d="M112 21l-4 10" />
            <path d="M168 23l-4 10" />
            <path d="M216 20l-4 10" />
            <path d="M314 21l-4 10" />
            <path d="M356 19l-4 10" />
          </g>
        </>
      )}

      {theme === 'bloom' && (
        <>
          <defs>
            <linearGradient id="lc-bloom" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff7fa" stopOpacity=".92" />
              <stop offset="1" stopColor="#f8d6e6" stopOpacity=".45" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-bloom)" d="M0 0H400V9C330 17 280 6 220 13C150 21 90 7 0 15Z" />
          <path
            fill="none"
            stroke="#7fa273"
            strokeOpacity=".48"
            strokeWidth="1.3"
            d="M0 10C80 22 150 6 220 14C290 22 340 8 400 14"
          />
          <g fill="#d9488a" opacity=".48">
            <circle cx="108" cy="16" r="3.2" />
            <circle cx="114" cy="13" r="2.8" />
            <circle cx="112" cy="20" r="2.8" />
            <circle cx="176" cy="18" r="3.2" />
            <circle cx="182" cy="15" r="2.8" />
            <circle cx="180" cy="22" r="2.8" />
            <circle cx="244" cy="15" r="3.2" />
            <circle cx="250" cy="12" r="2.8" />
            <circle cx="248" cy="19" r="2.8" />
            <circle cx="312" cy="18" r="3.2" />
            <circle cx="318" cy="15" r="2.8" />
            <circle cx="316" cy="22" r="2.8" />
          </g>
          <g fill="#8fb884" opacity=".5">
            <path d="M140 15c7-4 12-3 15 1-5 3-10 3-15-1Z" />
            <path d="M208 18c7-4 12-3 15 1-5 3-10 3-15-1Z" />
            <path d="M276 16c7-4 12-3 15 1-5 3-10 3-15-1Z" />
            <path d="M344 17c7-4 12-3 15 1-5 3-10 3-15-1Z" />
          </g>
          <g fill="#e85c96" opacity=".4">
            <ellipse cx="156" cy="28" rx="2.4" ry="1.4" transform="rotate(-24 156 28)" />
            <ellipse cx="268" cy="27" rx="2.4" ry="1.4" transform="rotate(18 268 27)" />
            <ellipse cx="352" cy="29" rx="2.2" ry="1.3" transform="rotate(-12 352 29)" />
          </g>
        </>
      )}

      {theme === 'jiangnan' && (
        <>
          <defs>
            <linearGradient id="lc-jiangnan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#4e7a76" stopOpacity=".82" />
              <stop offset="1" stopColor="#b8c8c6" stopOpacity=".55" />
            </linearGradient>
          </defs>
          <path fill="url(#lc-jiangnan)" d="M0 0H400V9C330 16 280 6 220 13C150 21 90 7 0 15Z" />
          <path
            fill="none"
            stroke="#3d5c60"
            strokeOpacity=".38"
            strokeWidth="1.2"
            d="M0 12Q25 17 50 12T100 12T150 12T200 12T250 12T300 12T350 12T400 12"
          />
          <g fill="none" stroke="#4e7a76" strokeOpacity=".42" strokeWidth="1">
            <path d="M112 13Q106 24 114 34" />
            <path d="M194 14Q188 26 196 36" />
            <path d="M276 13Q270 25 278 34" />
            <path d="M344 12Q338 24 346 34" />
          </g>
          <g fill="#4e7a76" opacity=".42">
            <ellipse cx="109" cy="24" rx="3" ry="1.1" transform="rotate(28 109 24)" />
            <ellipse cx="116" cy="29" rx="3" ry="1.1" transform="rotate(-24 116 29)" />
            <ellipse cx="191" cy="26" rx="3" ry="1.1" transform="rotate(28 191 26)" />
            <ellipse cx="198" cy="31" rx="3" ry="1.1" transform="rotate(-24 198 31)" />
            <ellipse cx="273" cy="25" rx="3" ry="1.1" transform="rotate(28 273 25)" />
            <ellipse cx="280" cy="29" rx="3" ry="1.1" transform="rotate(-24 280 29)" />
            <ellipse cx="341" cy="24" rx="3" ry="1.1" transform="rotate(28 341 24)" />
            <ellipse cx="348" cy="29" rx="3" ry="1.1" transform="rotate(-24 348 29)" />
          </g>
          <path fill="#a63a2e" opacity=".55" d="M368 12h8l-1 11h-6Z" />
        </>
      )}
    </g>
  </svg>
);

export default LanternCanopy;
