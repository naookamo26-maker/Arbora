/* ---------- 桜の木肌の起伏 ----------
   樹皮の画像は細かな割れだけを持つので、それより大きい起伏（縦の筋、こぶ、くぼみ）を形に足す。
   場所だけで決まる立体のむらを使い、UVの継ぎ目や枝の股でも段差を作らない。
   戻り値は面の外向きを正とした高さ（m）。r はその場所の太さの目安。 */
function reliefNoise(x,y,z){
  const i=Math.floor(x), j=Math.floor(y), k=Math.floor(z);
  const ease=t=>t*t*(3-2*t), u=ease(x-i), v=ease(y-j), w=ease(z-k);
  const at=(a,b,c)=>{
    let h=Math.imul(a,374761393)^Math.imul(b,668265263)^Math.imul(c,1274126177);
    h=Math.imul(h^h>>>13,1103515245);
    return ((h^h>>>16)>>>0)/2147483648-1;
  };
  const row=(b,c)=>at(i,b,c)*(1-u)+at(i+1,b,c)*u;
  return (row(j,k)*(1-v)+row(j+1,k)*v)*(1-w)+(row(j,k+1)*(1-v)+row(j+1,k+1)*v)*w;
}
// upright：幹のように立った所は1、横へ伸びた枝は0。立った所だけ縦長の筋にする
function cherryGnarl(x,y,z,upright){
  const wx=x+.05*reliefNoise(2.3*x,2.3*y+7,2.3*z), wz=z+.05*reliefNoise(2.3*x+19,2.3*y,2.3*z);
  // 筋：細い谷とゆるい背。谷は長く続かず、ところどころで途切れる
  const a=reliefNoise(9.5*wx,1.9*y,9.5*wz), b=reliefNoise(17*wx+31,3.6*y,17*wz);
  const furrow=.5-Math.exp(-((a/.17)**2))+.45*(.5-Math.exp(-((b/.2)**2)));
  const lump=reliefNoise(6.3*x+3,5.1*y,6.3*z+11)+.5*reliefNoise(13*x,11*y+5,13*z);
  return .024*furrow*(.25+.75*upright)+.018*lump;
}
