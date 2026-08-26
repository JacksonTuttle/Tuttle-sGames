const a=["🤖","🦾","👾","🛰️","🎯","🧠","🦊","🐙"];function e(n){const t=/ai_(\d+)/.exec(n||""),c=t?parseInt(t[1],10):0;return a[c%a.length]}export{e as a};
