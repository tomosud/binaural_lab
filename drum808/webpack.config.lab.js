// binaural_lab 用のビルド設定。
// 本家の本番設定（modern）をそのまま使い、出力先だけを ../808 に変える。
// 旧ブラウザ向け（legacy）は AudioWorklet が使えないので作らない。
var path = require("path");
var [modern] = require("./webpack.config.prod.js");

module.exports = {
  ...modern,
  output: {
    ...modern.output,
    path: path.join(__dirname, "..", "808"),
    publicPath: "",
    clean: true
  },
  performance: { hints: false }
};
