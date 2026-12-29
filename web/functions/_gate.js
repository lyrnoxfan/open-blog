function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// 密码页顶部的一枝紫藤（静态内联 SVG：CSP 为 default-src 'none'，不能引外部图片）
// 由主站 Wisteria 组件同一套生长算法固定种子生成，颜色走下方 --w0…--w4 令牌
const SPRIG_SVG = `<svg class="sprig" viewBox="0 0 160 96" aria-hidden="true"><path class="v" d="M3 12C40 4 64 18 96 10S140 6 157 13"/><path class="v2" d="M3 14C42 8 66 21 98 13S141 10 157 15"/><g transform="translate(8 10.8) rotate(35)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(44 8) rotate(148)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(104 15.2) rotate(32)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(152 13.2) rotate(150)"><path class="r" d="M0 0Q13 1.5 26 0"/><ellipse class="l1" cx="8.9" cy="-3" rx="6" ry="2.1" transform="rotate(-46 5.7 0)"/><ellipse class="l2" cx="8.9" cy="3" rx="6" ry="2.1" transform="rotate(46 5.7 0)"/><ellipse class="l2" cx="14.3" cy="-2.7" rx="5.4" ry="1.9" transform="rotate(-46 11.3 0)"/><ellipse class="l1" cx="14.3" cy="2.7" rx="5.4" ry="1.9" transform="rotate(46 11.3 0)"/><ellipse class="l1" cx="19.6" cy="-2.4" rx="4.9" ry="1.8" transform="rotate(-46 17 0)"/><ellipse class="l2" cx="19.6" cy="2.4" rx="4.9" ry="1.8" transform="rotate(46 17 0)"/><ellipse class="l2" cx="25" cy="-2.2" rx="4.3" ry="1.6" transform="rotate(-46 22.6 0)"/><ellipse class="l1" cx="25" cy="2.2" rx="4.3" ry="1.6" transform="rotate(46 22.6 0)"/><ellipse class="l1" cx="31" cy="0" rx="6" ry="2.2"/></g><g transform="translate(30 8.3)"><path class="s" d="M0 0Q-1.3 30 -0.5 60"/><ellipse class="t3 f" cx="-1.1" cy="35.6" rx="2.6" ry="2.1" transform="rotate(-5 -1.1 36)"/><ellipse class="t1 k f" cx="-1.1" cy="37.1" rx="1.3" ry="0.9" transform="rotate(-5 -1.1 36)"/><ellipse class="b f" cx="-0.3" cy="57.3" rx="1.3" ry="1.7" transform="rotate(-3.4 -0.3 57.3)"/><ellipse class="t1 f" cx="-2.6" cy="14.1" rx="3.6" ry="2.9" transform="rotate(1.2 -2.6 14.7)"/><ellipse class="t0 k f" cx="-2.6" cy="16.2" rx="1.8" ry="1.3" transform="rotate(1.2 -2.6 14.7)"/><ellipse class="t2 f" cx="1.4" cy="22.2" rx="3.3" ry="2.6" transform="rotate(14 1.4 22.7)"/><ellipse class="t0 k f" cx="1.4" cy="24.1" rx="1.6" ry="1.2" transform="rotate(14 1.4 22.7)"/><ellipse class="t4 f" cx="-1.9" cy="49" rx="2.4" ry="1.9" transform="rotate(-13.2 -1.9 49.3)"/><ellipse class="t2 k f" cx="-1.9" cy="50.3" rx="1.2" ry="0.9" transform="rotate(-13.2 -1.9 49.3)"/><ellipse class="t3 f" cx="1.1" cy="43.6" rx="2.6" ry="2.1" transform="rotate(22.7 1.1 44)"/><ellipse class="t1 k f" cx="1.1" cy="45.1" rx="1.3" ry="0.9" transform="rotate(22.7 1.1 44)"/><ellipse class="t2 f" cx="-3.9" cy="27.5" rx="3.2" ry="2.6" transform="rotate(-25.1 -3.9 28)"/><ellipse class="t0 k f" cx="-3.9" cy="29.4" rx="1.6" ry="1.2" transform="rotate(-25.1 -3.9 28)"/><ellipse class="t1 f" cx="3.9" cy="8.8" rx="3.6" ry="2.9" transform="rotate(22 3.9 9.3)"/><ellipse class="t0 k f" cx="3.9" cy="10.8" rx="1.8" ry="1.3" transform="rotate(22 3.9 9.3)"/><ellipse class="t1" cx="-4.9" cy="6.1" rx="4.1" ry="3.2" transform="rotate(-40.4 -4.9 6.7)"/><ellipse class="t0 k" cx="-4.9" cy="8.4" rx="2" ry="1.5" transform="rotate(-40.4 -4.9 6.7)"/><ellipse class="t2" cx="3.1" cy="30.2" rx="3.2" ry="2.6" transform="rotate(20.4 3.1 30.7)"/><ellipse class="t0 k" cx="3.1" cy="32" rx="1.6" ry="1.2" transform="rotate(20.4 3.1 30.7)"/><ellipse class="t3" cx="-3.7" cy="40.9" rx="2.7" ry="2.1" transform="rotate(-17.5 -3.7 41.3)"/><ellipse class="t1 k" cx="-3.7" cy="42.5" rx="1.3" ry="1" transform="rotate(-17.5 -3.7 41.3)"/><ellipse class="t4" cx="1.2" cy="51.7" rx="2.1" ry="1.7" transform="rotate(24.4 1.2 52)"/><ellipse class="t2 k" cx="1.2" cy="52.9" rx="1" ry="0.8" transform="rotate(24.4 1.2 52)"/><ellipse class="t2" cx="-4.6" cy="19.4" rx="3.8" ry="3" transform="rotate(-35.1 -4.6 20)"/><ellipse class="t0 k" cx="-4.6" cy="21.6" rx="1.9" ry="1.4" transform="rotate(-35.1 -4.6 20)"/><ellipse class="t1" cx="4.3" cy="16.8" rx="3.4" ry="2.8" transform="rotate(16 4.3 17.3)"/><ellipse class="t0 k" cx="4.3" cy="18.8" rx="1.7" ry="1.2" transform="rotate(16 4.3 17.3)"/><ellipse class="b" cx="-1.9" cy="54.7" rx="1.3" ry="1.7" transform="rotate(-32.8 -1.9 54.7)"/><ellipse class="t3" cx="1.3" cy="38.3" rx="2.7" ry="2.2" transform="rotate(7.9 1.3 38.7)"/><ellipse class="t1 k" cx="1.3" cy="39.8" rx="1.4" ry="1" transform="rotate(7.9 1.3 38.7)"/><ellipse class="t2" cx="-2.8" cy="32.9" rx="3.2" ry="2.6" transform="rotate(-10.4 -2.8 33.3)"/><ellipse class="t0 k" cx="-2.8" cy="34.7" rx="1.6" ry="1.2" transform="rotate(-10.4 -2.8 33.3)"/><ellipse class="t1" cx="3.5" cy="3.4" rx="3.8" ry="3" transform="rotate(17.4 3.5 4)"/><ellipse class="t0 k" cx="3.5" cy="5.6" rx="1.9" ry="1.4" transform="rotate(17.4 3.5 4)"/><ellipse class="b" cx="-0" cy="60" rx="1.3" ry="1.7" transform="rotate(1.4 -0 60)"/><ellipse class="t2" cx="-1.7" cy="11.5" rx="3.6" ry="2.9" transform="rotate(-4.5 -1.7 12)"/><ellipse class="t0 k" cx="-1.7" cy="13.5" rx="1.8" ry="1.3" transform="rotate(-4.5 -1.7 12)"/><ellipse class="t2" cx="0.3" cy="24.9" rx="3.1" ry="2.5" transform="rotate(12.6 0.3 25.3)"/><ellipse class="t0 k" cx="0.3" cy="26.6" rx="1.5" ry="1.1" transform="rotate(12.6 0.3 25.3)"/><ellipse class="t3" cx="-0.9" cy="46.3" rx="2.7" ry="2.1" transform="rotate(-2.9 -0.9 46.7)"/><ellipse class="t1 k" cx="-0.9" cy="47.8" rx="1.3" ry="1" transform="rotate(-2.9 -0.9 46.7)"/></g><g transform="translate(58 9)"><path class="s" d="M0 0Q0.5 40 0.2 80"/><ellipse class="t3 f" cx="0.5" cy="50.7" rx="3.3" ry="2.7" transform="rotate(2.4 0.5 51.2)"/><ellipse class="t1 k f" cx="0.5" cy="52.6" rx="1.7" ry="1.2" transform="rotate(2.4 0.5 51.2)"/><ellipse class="t1 f" cx="1.8" cy="16.4" rx="4.4" ry="3.5" transform="rotate(12.4 1.8 17.1)"/><ellipse class="t0 k f" cx="1.8" cy="19" rx="2.2" ry="1.6" transform="rotate(12.4 1.8 17.1)"/><ellipse class="t2 f" cx="-1.1" cy="29.6" rx="3.7" ry="3" transform="rotate(-21.5 -1.1 30.2)"/><ellipse class="t0 k f" cx="-1.1" cy="31.8" rx="1.9" ry="1.3" transform="rotate(-21.5 -1.1 30.2)"/><ellipse class="b f" cx="1" cy="72.1" rx="1.5" ry="2" transform="rotate(15.2 1 72.1)"/><ellipse class="t4 f" cx="-1" cy="63.9" rx="2.6" ry="2.1" transform="rotate(-1.5 -1 64.3)"/><ellipse class="t2 k f" cx="-1" cy="65.4" rx="1.3" ry="1" transform="rotate(-1.5 -1 64.3)"/><ellipse class="t2 f" cx="2.9" cy="37.5" rx="3.6" ry="2.9" transform="rotate(4.6 2.9 38.1)"/><ellipse class="t0 k f" cx="2.9" cy="39.6" rx="1.8" ry="1.3" transform="rotate(4.6 2.9 38.1)"/><ellipse class="t1 f" cx="-3.6" cy="8.6" rx="4.3" ry="3.4" transform="rotate(-24.4 -3.6 9.2)"/><ellipse class="t0 k f" cx="-3.6" cy="11" rx="2.1" ry="1.5" transform="rotate(-24.4 -3.6 9.2)"/><ellipse class="t1 f" cx="5.7" cy="3.2" rx="5.1" ry="4.1" transform="rotate(14.6 5.7 4)"/><ellipse class="t0 k f" cx="5.7" cy="6.2" rx="2.6" ry="1.8" transform="rotate(14.6 5.7 4)"/><ellipse class="t2 f" cx="-2.5" cy="42.7" rx="3.7" ry="3" transform="rotate(-20.5 -2.5 43.3)"/><ellipse class="t0 k f" cx="-2.5" cy="44.9" rx="1.9" ry="1.3" transform="rotate(-20.5 -2.5 43.3)"/><ellipse class="t3 f" cx="2.6" cy="58.6" rx="2.9" ry="2.3" transform="rotate(19 2.6 59)"/><ellipse class="t1 k f" cx="2.6" cy="60.2" rx="1.4" ry="1" transform="rotate(19 2.6 59)"/><ellipse class="b f" cx="-1" cy="77.4" rx="1.4" ry="1.8" transform="rotate(-33.7 -1 77.4)"/><ellipse class="t2 f" cx="4.8" cy="24.4" rx="3.6" ry="2.9" transform="rotate(17.8 4.8 25)"/><ellipse class="t0 k f" cx="4.8" cy="26.5" rx="1.8" ry="1.3" transform="rotate(17.8 4.8 25)"/><ellipse class="t2 f" cx="-5" cy="21.7" rx="4" ry="3.2" transform="rotate(-37.3 -5 22.3)"/><ellipse class="t0 k f" cx="-5" cy="24" rx="2" ry="1.5" transform="rotate(-37.3 -5 22.3)"/><ellipse class="b" cx="1.2" cy="80" rx="1.4" ry="1.9" transform="rotate(40.3 1.2 80)"/><ellipse class="t3" cx="-3" cy="55.9" rx="3.2" ry="2.5" transform="rotate(-18.8 -3 56.4)"/><ellipse class="t1 k" cx="-3" cy="57.7" rx="1.6" ry="1.1" transform="rotate(-18.8 -3 56.4)"/><ellipse class="t3" cx="4.3" cy="45.5" rx="3" ry="2.4" transform="rotate(28.8 4.3 45.9)"/><ellipse class="t1 k" cx="4.3" cy="47.2" rx="1.5" ry="1.1" transform="rotate(28.8 4.3 45.9)"/><ellipse class="t1" cx="6.6" cy="11.2" rx="4.2" ry="3.4" transform="rotate(13.7 6.6 11.9)"/><ellipse class="t0 k" cx="6.6" cy="13.6" rx="2.1" ry="1.5" transform="rotate(13.7 6.6 11.9)"/><ellipse class="t3" cx="-4.2" cy="34.9" rx="3.4" ry="2.7" transform="rotate(-17.6 -4.2 35.4)"/><ellipse class="t1 k" cx="-4.2" cy="36.9" rx="1.7" ry="1.2" transform="rotate(-17.6 -4.2 35.4)"/><ellipse class="t3" cx="2.6" cy="66.5" rx="2.5" ry="2" transform="rotate(18.8 2.6 66.9)"/><ellipse class="t1 k" cx="2.6" cy="68" rx="1.3" ry="0.9" transform="rotate(18.8 2.6 66.9)"/><ellipse class="b" cx="-1.5" cy="69.5" rx="1.4" ry="1.9" transform="rotate(-22 -1.5 69.5)"/><ellipse class="t2" cx="4.6" cy="32.3" rx="3.5" ry="2.8" transform="rotate(17.2 4.6 32.8)"/><ellipse class="t0 k" cx="4.6" cy="34.3" rx="1.7" ry="1.2" transform="rotate(17.2 4.6 32.8)"/><ellipse class="t1" cx="-5.1" cy="13.8" rx="4.5" ry="3.6" transform="rotate(-11 -5.1 14.5)"/><ellipse class="t0 k" cx="-5.1" cy="16.4" rx="2.2" ry="1.6" transform="rotate(-11 -5.1 14.5)"/><ellipse class="t3" cx="-2.6" cy="48" rx="3.4" ry="2.7" transform="rotate(-26.7 -2.6 48.6)"/><ellipse class="t1 k" cx="-2.6" cy="50" rx="1.7" ry="1.2" transform="rotate(-26.7 -2.6 48.6)"/><ellipse class="t3" cx="2.3" cy="53.4" rx="2.9" ry="2.3" transform="rotate(26.5 2.3 53.8)"/><ellipse class="t1 k" cx="2.3" cy="55" rx="1.4" ry="1" transform="rotate(26.5 2.3 53.8)"/><ellipse class="t2" cx="3.2" cy="19.1" rx="4.5" ry="3.6" transform="rotate(23.2 3.2 19.7)"/><ellipse class="t0 k" cx="3.2" cy="21.6" rx="2.2" ry="1.6" transform="rotate(23.2 3.2 19.7)"/><ellipse class="t2" cx="-2" cy="27.1" rx="3.5" ry="2.8" transform="rotate(-26 -2 27.6)"/><ellipse class="t0 k" cx="-2" cy="29.1" rx="1.8" ry="1.3" transform="rotate(-26 -2 27.6)"/><ellipse class="b" cx="0.7" cy="74.8" rx="1.5" ry="2" transform="rotate(20.8 0.7 74.8)"/><ellipse class="t3" cx="-0.3" cy="61.3" rx="2.6" ry="2.1" transform="rotate(-13.1 -0.3 61.7)"/><ellipse class="t1 k" cx="-0.3" cy="62.8" rx="1.3" ry="0.9" transform="rotate(-13.1 -0.3 61.7)"/><ellipse class="t2" cx="0.8" cy="40.2" rx="3.3" ry="2.6" transform="rotate(12.6 0.8 40.7)"/><ellipse class="t0 k" cx="0.8" cy="42.1" rx="1.7" ry="1.2" transform="rotate(12.6 0.8 40.7)"/><ellipse class="t1" cx="-0.6" cy="5.9" rx="5.1" ry="4" transform="rotate(10.2 -0.6 6.6)"/><ellipse class="t0 k" cx="-0.6" cy="8.7" rx="2.5" ry="1.8" transform="rotate(10.2 -0.6 6.6)"/></g><g transform="translate(88 13.2)"><path class="s" d="M0 0Q-0.8 33 -0.3 66"/><ellipse class="t3 f" cx="-0" cy="30.5" rx="2.9" ry="2.4" transform="rotate(-11.1 -0 31)"/><ellipse class="t1 k f" cx="-0" cy="32.2" rx="1.5" ry="1.1" transform="rotate(-11.1 -0 31)"/><ellipse class="b f" cx="-0.4" cy="66" rx="1.3" ry="1.7" transform="rotate(-6.1 -0.4 66)"/><ellipse class="t1 f" cx="-1.7" cy="8.8" rx="4.1" ry="3.3" transform="rotate(-11.1 -1.7 9.4)"/><ellipse class="t0 k f" cx="-1.7" cy="11.1" rx="2" ry="1.5" transform="rotate(-11.1 -1.7 9.4)"/><ellipse class="t4 f" cx="0.6" cy="52.2" rx="2.2" ry="1.8" transform="rotate(13.9 0.6 52.5)"/><ellipse class="t2 k f" cx="0.6" cy="53.5" rx="1.1" ry="0.8" transform="rotate(13.9 0.6 52.5)"/><ellipse class="t3 f" cx="-1.9" cy="44" rx="2.6" ry="2.1" transform="rotate(-9.4 -1.9 44.4)"/><ellipse class="t1 k f" cx="-1.9" cy="45.5" rx="1.3" ry="0.9" transform="rotate(-9.4 -1.9 44.4)"/><ellipse class="t1 f" cx="3.1" cy="17" rx="3.4" ry="2.7" transform="rotate(10.4 3.1 17.5)"/><ellipse class="t0 k f" cx="3.1" cy="18.9" rx="1.7" ry="1.2" transform="rotate(10.4 3.1 17.5)"/><ellipse class="t2 f" cx="-3.4" cy="22.3" rx="3.8" ry="3" transform="rotate(-24.5 -3.4 22.9)"/><ellipse class="t0 k f" cx="-3.4" cy="24.5" rx="1.9" ry="1.4" transform="rotate(-24.5 -3.4 22.9)"/><ellipse class="t3 f" cx="2.1" cy="38.6" rx="2.9" ry="2.3" transform="rotate(16.8 2.1 39)"/><ellipse class="t1 k f" cx="2.1" cy="40.3" rx="1.5" ry="1" transform="rotate(16.8 2.1 39)"/><ellipse class="b f" cx="-1.9" cy="57.9" rx="1.3" ry="1.7" transform="rotate(-36 -1.9 57.9)"/><ellipse class="t1 f" cx="6" cy="3.4" rx="3.9" ry="3.1" transform="rotate(16 6 4)"/><ellipse class="t0 k f" cx="6" cy="5.6" rx="1.9" ry="1.4" transform="rotate(16 6 4)"/><ellipse class="b" cx="1.2" cy="60.6" rx="1.4" ry="1.8" transform="rotate(17.7 1.2 60.6)"/><ellipse class="t3" cx="-3.9" cy="35.9" rx="3" ry="2.4" transform="rotate(-26 -3.9 36.3)"/><ellipse class="t1 k" cx="-3.9" cy="37.6" rx="1.5" ry="1.1" transform="rotate(-26 -3.9 36.3)"/><ellipse class="t2" cx="4.1" cy="25" rx="3.7" ry="2.9" transform="rotate(25.8 4.1 25.6)"/><ellipse class="t0 k" cx="4.1" cy="27.1" rx="1.8" ry="1.3" transform="rotate(25.8 4.1 25.6)"/><ellipse class="t2" cx="-5.4" cy="14.2" rx="4.1" ry="3.3" transform="rotate(-29.5 -5.4 14.8)"/><ellipse class="t0 k" cx="-5.4" cy="16.5" rx="2.1" ry="1.5" transform="rotate(-29.5 -5.4 14.8)"/><ellipse class="t3" cx="2.1" cy="46.7" rx="2.7" ry="2.1" transform="rotate(24.8 2.1 47.1)"/><ellipse class="t1 k" cx="2.1" cy="48.3" rx="1.3" ry="1" transform="rotate(24.8 2.1 47.1)"/><ellipse class="t4" cx="-2.8" cy="49.4" rx="2.7" ry="2.2" transform="rotate(-20.4 -2.8 49.8)"/><ellipse class="t2 k" cx="-2.8" cy="51" rx="1.4" ry="1" transform="rotate(-20.4 -2.8 49.8)"/><ellipse class="t1" cx="3.9" cy="11.6" rx="3.4" ry="2.8" transform="rotate(36.6 3.9 12.1)"/><ellipse class="t0 k" cx="3.9" cy="13.5" rx="1.7" ry="1.2" transform="rotate(36.6 3.9 12.1)"/><ellipse class="t2" cx="-3.6" cy="27.8" rx="3.3" ry="2.6" transform="rotate(-20.2 -3.6 28.3)"/><ellipse class="t0 k" cx="-3.6" cy="29.6" rx="1.6" ry="1.2" transform="rotate(-20.2 -3.6 28.3)"/><ellipse class="t2" cx="1.6" cy="33.2" rx="3" ry="2.4" transform="rotate(23.1 1.6 33.7)"/><ellipse class="t0 k" cx="1.6" cy="34.9" rx="1.5" ry="1.1" transform="rotate(23.1 1.6 33.7)"/><ellipse class="b" cx="-1.1" cy="63.3" rx="1.1" ry="1.5" transform="rotate(-5.7 -1.1 63.3)"/><ellipse class="t1" cx="-3.1" cy="6" rx="4.3" ry="3.5" transform="rotate(-23.1 -3.1 6.7)"/><ellipse class="t0 k" cx="-3.1" cy="8.5" rx="2.2" ry="1.6" transform="rotate(-23.1 -3.1 6.7)"/><ellipse class="t3" cx="0.2" cy="54.9" rx="2.1" ry="1.7" transform="rotate(-2.6 0.2 55.2)"/><ellipse class="t1 k" cx="0.2" cy="56.1" rx="1" ry="0.8" transform="rotate(-2.6 0.2 55.2)"/><ellipse class="t3" cx="-1.4" cy="41.3" rx="2.8" ry="2.2" transform="rotate(-5.9 -1.4 41.7)"/><ellipse class="t1 k" cx="-1.4" cy="42.9" rx="1.4" ry="1" transform="rotate(-5.9 -1.4 41.7)"/><ellipse class="t2" cx="0" cy="19.6" rx="3.6" ry="2.9" transform="rotate(-4.6 0 20.2)"/><ellipse class="t0 k" cx="0" cy="21.7" rx="1.8" ry="1.3" transform="rotate(-4.6 0 20.2)"/></g><g transform="translate(122 16)"><path class="s" d="M0 0Q3.1 26 1.2 52"/><ellipse class="t1 f" cx="1.1" cy="16.8" rx="3.7" ry="3" transform="rotate(-7.9 1.1 17.3)"/><ellipse class="t0 k f" cx="1.1" cy="18.9" rx="1.9" ry="1.3" transform="rotate(-7.9 1.1 17.3)"/><ellipse class="b f" cx="1" cy="52" rx="1.1" ry="1.5" transform="rotate(-7.5 1 52)"/><ellipse class="t3 f" cx="2.5" cy="38.3" rx="2.3" ry="1.9" transform="rotate(-4.3 2.5 38.7)"/><ellipse class="t1 k f" cx="2.5" cy="39.6" rx="1.2" ry="0.8" transform="rotate(-4.3 2.5 38.7)"/><ellipse class="t1 f" cx="2.6" cy="3.4" rx="4.1" ry="3.3" transform="rotate(14.2 2.6 4)"/><ellipse class="t0 k f" cx="2.6" cy="5.7" rx="2" ry="1.5" transform="rotate(14.2 2.6 4)"/><ellipse class="t3 f" cx="0.2" cy="30.2" rx="3.1" ry="2.5" transform="rotate(-28.4 0.2 30.7)"/><ellipse class="t1 k f" cx="0.2" cy="32" rx="1.6" ry="1.1" transform="rotate(-28.4 0.2 30.7)"/><ellipse class="t2 f" cx="4.4" cy="24.9" rx="2.8" ry="2.3" transform="rotate(26.6 4.4 25.3)"/><ellipse class="t0 k f" cx="4.4" cy="26.5" rx="1.4" ry="1" transform="rotate(26.6 4.4 25.3)"/><ellipse class="t1 f" cx="-3.8" cy="8.8" rx="3.9" ry="3.1" transform="rotate(-36.6 -3.8 9.3)"/><ellipse class="t0 k f" cx="-3.8" cy="11" rx="1.9" ry="1.4" transform="rotate(-36.6 -3.8 9.3)"/><ellipse class="t3 f" cx="-0.1" cy="43.7" rx="2.1" ry="1.7" transform="rotate(-30.2 -0.1 44)"/><ellipse class="t1 k f" cx="-0.1" cy="44.9" rx="1" ry="0.8" transform="rotate(-30.2 -0.1 44)"/><ellipse class="b f" cx="3.1" cy="46.7" rx="1.2" ry="1.6" transform="rotate(32.8 3.1 46.7)"/><ellipse class="t2" cx="6" cy="11.4" rx="3.8" ry="3" transform="rotate(15.5 6 12)"/><ellipse class="t0 k" cx="6" cy="13.6" rx="1.9" ry="1.4" transform="rotate(15.5 6 12)"/><ellipse class="t2" cx="-2.1" cy="22.1" rx="3.6" ry="2.9" transform="rotate(-26 -2.1 22.7)"/><ellipse class="t0 k" cx="-2.1" cy="24.2" rx="1.8" ry="1.3" transform="rotate(-26 -2.1 22.7)"/><ellipse class="t3" cx="4.8" cy="32.9" rx="2.7" ry="2.1" transform="rotate(28.9 4.8 33.3)"/><ellipse class="t1 k" cx="4.8" cy="34.5" rx="1.3" ry="1" transform="rotate(28.9 4.8 33.3)"/><ellipse class="t3" cx="-0.4" cy="35.6" rx="2.4" ry="1.9" transform="rotate(-23.4 -0.4 36)"/><ellipse class="t1 k" cx="-0.4" cy="37" rx="1.2" ry="0.9" transform="rotate(-23.4 -0.4 36)"/><ellipse class="t2" cx="4.5" cy="19.4" rx="3.7" ry="3" transform="rotate(28.9 4.5 20)"/><ellipse class="t0 k" cx="4.5" cy="21.6" rx="1.9" ry="1.3" transform="rotate(28.9 4.5 20)"/><ellipse class="t1" cx="-2.2" cy="14.1" rx="4" ry="3.2" transform="rotate(-28.9 -2.2 14.7)"/><ellipse class="t0 k" cx="-2.2" cy="16.4" rx="2" ry="1.5" transform="rotate(-28.9 -2.2 14.7)"/><ellipse class="b" cx="0.8" cy="49.3" rx="1.2" ry="1.6" transform="rotate(-0.6 0.8 49.3)"/><ellipse class="t3" cx="2.7" cy="41" rx="2.3" ry="1.8" transform="rotate(19.3 2.7 41.3)"/><ellipse class="t1 k" cx="2.7" cy="42.3" rx="1.1" ry="0.8" transform="rotate(19.3 2.7 41.3)"/><ellipse class="t1" cx="1.5" cy="6.1" rx="3.9" ry="3.1" transform="rotate(12.5 1.5 6.7)"/><ellipse class="t0 k" cx="1.5" cy="8.3" rx="1.9" ry="1.4" transform="rotate(12.5 1.5 6.7)"/><ellipse class="t3" cx="1.4" cy="27.5" rx="3.3" ry="2.6" transform="rotate(0.3 1.4 28)"/><ellipse class="t1 k" cx="1.4" cy="29.4" rx="1.7" ry="1.2" transform="rotate(0.3 1.4 28)"/></g></svg>`;

// 登录前不能借用站内资源。山、舟与倒影共享线稿，昼夜只换色。
const LANDSCAPE = `<svg class="lake" aria-hidden="true" viewBox="0 0 800 610" preserveAspectRatio="xMidYMax slice">
<defs>
  <linearGradient id="wash" x2="0" y2="1">
    <stop stop-color="currentColor" stop-opacity=".85"/>
    <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="water" x2="0" y2="1">
    <stop stop-color="var(--mist)"/>
    <stop offset="1" stop-color="var(--lake)"/>
  </linearGradient>
  <radialGradient id="light">
    <stop stop-color="var(--sun)" stop-opacity=".48"/>
    <stop offset="1" stop-color="var(--sun)" stop-opacity="0"/>
  </radialGradient>
  <path id="wing" d="M0 0Q14-5 22 4Q26-9 44-10Q28-6 23 9Q14 0 0 0" fill="currentColor"/>
  <g id="shore" fill="url(#wash)">
    <path opacity=".32" d="M0 176l45 28 33-10 51 31 20-4 39 20 24-5 66 30 83-54 20 1 67-44 24 2 31-19 60 40 13-4 45 36 84 32 95 55v98H0Z"/>
    <path opacity=".52" d="M0 260l82 26 61-35 23 3 76-55 23 2 68-55 18 2 16 21 21 8 51 51 29-1 33 28 21 3 63 54 83 43H0Z"/>
    <path opacity=".7" d="M800 130l-48 34-21-4-80 50-37 5-53 43-15-1-28 24-48 19-45 32-85 16-52 33h512Z"/>
    <path d="M0 185l57 22 14 12 35 5 31 29 45 13 63 49 97 34 92 31H0Z"/>
    <path d="M800 245q-39 31-62 31l-35 26-18-2-62 37-45 5-37 21-88 17h347Z"/>
  </g>
  <g id="boat">
    <path fill="currentColor" d="M-92-24Q-19-7 92-23L68-3Q2 5-74-5ZM-27-19v-12q3-29 26-30l49 1q19 2 20 24v18h-9q0-39-25-39-17 0-18 38Z"/>
    <path fill="none" stroke="currentColor" stroke-width="2" d="M21-18v-19q4-31 27-14l3 33M-64-17l-49 24"/>
    <path fill="currentColor" d="M-52-51l14 8h-29ZM-60-42h14l-2 7 10 17-26 1 9-18Z"/>
    <rect x="31" y="-43" rx="4" width="11" height="16" fill="var(--sun)"/>
  </g>
</defs>
<circle cx="541" cy="165" r="155" fill="url(#light)"/>
<circle cx="541" cy="165" r="49" fill="var(--sun)"/>
<use href="#wing" transform="translate(403 105) rotate(-6) scale(.76)"/>
<use href="#wing" transform="translate(368 90) rotate(18) scale(.49)"/>
<use href="#wing" transform="translate(397 69) scale(.42)"/>
<use href="#shore"/>
<path d="M0 375H800V610H0Z" fill="url(#water)"/>
<use href="#shore" transform="translate(0 641) scale(1 -.7)" opacity=".26"/>
<path stroke="var(--sun)" stroke-linecap="round" opacity=".62" stroke-width="3" d="M524 389h38m-47 5h32m-18 6h56m-76 7h38m-23 11h52m-71 8h34m-14 12h21m-4 17h23m-64 13h34m-11 28h19m-49 19h17"/>
<g stroke="currentColor" fill="none" opacity=".28">
  <path d="M0 376h215m-74 3h182m385 1h92m-124 19h96M0 417h139m24 4h31m128-19h55M277 436h79m-34 5h14m254 2h164M66 475h91m400 10h123m-493 62h135m-7 8h24m282 5h165M0 580h90"/>
  <path d="M272 502q103-9 281-1m-314 8q174-5 211-1m-143 13h101m11-1h68m-126 11h70"/>
</g>
<use href="#boat" transform="translate(408 500) scale(.83)"/>
<use href="#boat" transform="translate(408 503) scale(.83 -.52)" opacity=".16"/>
</svg>`;

const STYLE = `
:root{
  color-scheme:light;
  --paper:#fbfaf7;--ink:#282335;--soft:#615d71;--rule:#cbc5d5;--accent:#65498d;
  --sky:#e5e1f0;--mist:#faf7ef;--lake:#d2d4e3;--sun:#f39b74;--ridge:#5a5880;
  --w0:#5d4291;--w1:#7b5fb3;--w2:#9a82c9;--w3:#bba9dd;--w4:#dcd0ee;--bud:#bcc8b4;--vine:#667085;--leaf:#6e8f71;--leaf-2:#93ac97;
  --serif:Georgia,"Songti SC","STSong","Noto Serif SC","Noto Serif CJK SC",serif;
}
@media(prefers-color-scheme:dark){
  :root{
    color-scheme:dark;
    --paper:#1c1d2b;--ink:#f2eefb;--soft:#c4bfd4;--rule:#54536a;--accent:#ccb6f4;
    --sky:#252443;--mist:#64628b;--lake:#292943;--sun:#ffe9bc;--ridge:#080d2c;
    --vine:#161b35;--leaf:#738694;--leaf-2:#607986;
  }
}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;display:grid;grid-template-columns:52% 48%;color:var(--ink);background:var(--paper);font-family:system-ui,sans-serif}
.scene{position:relative;overflow:hidden;isolation:isolate;background:linear-gradient(var(--sky),var(--mist) 72%)}
.lake{position:absolute;bottom:0;width:100%;height:min(72%,58vw);color:var(--ridge);z-index:-1}
.sprig{position:absolute;top:-2%;right:-6%;width:74%;max-height:42%;overflow:visible}
.sprig .v,.sprig .v2{fill:none;stroke:var(--vine);stroke-width:2.6;stroke-linecap:round;opacity:.78}
.sprig .v2{stroke-width:1.2;opacity:.6}
.sprig .s,.sprig .r{fill:none;stroke:var(--leaf);stroke-width:.8;opacity:.6}
.sprig .t0{fill:var(--w0)}.sprig .t1{fill:var(--w1)}.sprig .t2{fill:var(--w2)}.sprig .t3{fill:var(--w3)}.sprig .t4{fill:var(--w4)}
.sprig .b{fill:var(--bud)}.sprig .k{opacity:.85}.sprig .f{opacity:.62}
.sprig .l1{fill:var(--leaf)}.sprig .l2{fill:var(--leaf-2)}
.verse{position:absolute;top:13%;left:10%;writing-mode:vertical-rl;letter-spacing:.28em;font:clamp(18px,1.65vw,28px)/1.9 var(--serif)}
.verse span{padding-top:1.5em}
.verse b{display:inline-grid;place-items:center;width:1.6em;height:1.6em;background:#a2393c;border-radius:3px;color:white;font:normal .74em var(--serif);letter-spacing:0;margin-top:.7em;transform:rotate(-5deg);box-shadow:inset 0 0 0 2px #ffffff55}
main{padding:clamp(24px,6vw,96px);display:flex;flex-direction:column;align-items:center;gap:2rem}
header,section,footer{width:min(100%,24rem)}
header,footer,.field,button{display:flex;align-items:center}
header,footer{color:var(--soft);font:13px var(--serif);letter-spacing:.13em}
header{gap:12px;text-transform:uppercase}
header:before,footer:after{content:"";width:36px;border-top:1px solid var(--rule)}
section{margin-block:auto}
h1{margin:0 0 14px;font:600 clamp(36px,4vw,64px)/1.3 var(--serif);letter-spacing:.12em}
p{margin:0 0 40px;color:var(--soft);line-height:1.8;font:17px/1.8 var(--serif)}
label{font-size:14px;letter-spacing:.14em}
.field{border-bottom:1px solid var(--rule);margin:4px 0 28px;gap:14px;color:var(--soft)}
.field:focus-within{color:var(--accent);border-color:currentColor;box-shadow:0 1px currentColor}
input{min-width:0;width:100%;background:transparent;border:none;padding:14px 0;outline:none;color:var(--ink);font:17px/1.6 system-ui}
input::placeholder{color:var(--soft)}
button{justify-content:center;gap:15px;width:100%;min-height:52px;background:var(--accent);color:var(--paper);border:0;border-radius:8px;font:600 17px var(--serif);letter-spacing:.14em;cursor:pointer}
button:hover{filter:brightness(1.09)}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
a{display:block;text-align:center;padding:16px;color:var(--soft);text-underline-offset:.3em}
footer{gap:14px;font-style:italic;font-size:17px}
footer:after{flex:1}
@media(width<760px) and (orientation:portrait), (width<610px){
  body{grid-template-columns:100%;grid-template-rows:clamp(225px,39svh,440px) auto}
  .lake{height:100%;width:100%}
  .sprig{width:43%;top:-5%}
  .verse{top:9%;left:7%;font-size:16px}
  main{gap:24px;padding:30px clamp(24px,9vw,60px)}
  p{margin-bottom:24px;font-size:16px}
  footer{font-size:15px}
}
@media(width<610px) and (height<560px){
  body{grid-template-rows:0 auto}
  main{gap:16px;padding-block:18px}
  footer{display:none}
}
@media(610px<=width<760px) and (orientation:landscape){
  main{padding:26px}
}
@media(height<670px) and (orientation:portrait){
  main{gap:12px;padding-block:18px}
  footer{display:none}
  p{margin-bottom:16px}
  h1{font-size:30px;margin-bottom:6px}
  .field{margin-bottom:18px}
}
@media(min-aspect-ratio:2/1){
  .scene{min-height:31vw}
}
@media(prefers-reduced-motion:no-preference){
  section{animation:arrive .5s ease-out both}
  @keyframes arrive{from{opacity:.5;transform:translateY(8px)}}
}
`;

// 口令和退出页共用无脚本模板。returnTo 只作为转义后的表单值。
function gate(signOut, returnTo) {
  const date = new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "full",
    timeZone: "Asia/Shanghai",
  }).format(new Date());
  const heading = signOut ? "退出登录" : "藤笺";
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive,nosnippet">
<title>${signOut ? heading : "凭口令入"} | My Blog · 藤笺</title>
<style>${STYLE}</style>
</head>
<body>
<div class="scene" aria-hidden="true">
  ${LANDSCAPE}${SPRIG_SVG}
  <div class="verse">藤花半架<br><span>闲笔数行<b>爱</b></span></div>
</div>
<main>
<header>${date}</header>
<section>
<h1>${heading}</h1>
<p>${signOut ? "退出后，需重新输入口令才能阅读。未发送的本地草稿会保留。" : "此笺有锁，凭口令可入。"}</p>
<form method="post" action="${signOut ? "/__logout" : "/__auth"}">
${signOut ? "" : `<input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}">
<label for="password">口令</label>
<div class="field">
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 4v4"/></svg>
  <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="128" placeholder="输入口令">
</div>`}
<button type="submit">${signOut ? "确认退出" : "启封"}<svg width="24" height="18" viewBox="0 0 24 18" stroke="currentColor" fill="none" stroke-width="1.5" aria-hidden="true"><path d="M1 9h21l-7-7m7 7-7 7"/></svg></button>
</form>
${signOut ? '<a href="/">暂不退出，回卷首</a>' : ""}
</section>
<footer>Open Blog</footer>
</main>
</body>
</html>`;
}

export const loginPage = returnTo => gate(false, returnTo);
export const logoutPage = () => gate(true);
