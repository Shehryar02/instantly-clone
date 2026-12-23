// Build verification fixture only: no Google Fonts fetches, no deployable font asset.
module.exports = {
  'https://fonts.googleapis.com/css2?family=Geist:wght@100..900&display=swap': '/* latin */\n@font-face { font-family: "Geist"; font-style: normal; font-weight: 100 900; src: local("Arial"); }',
  'https://fonts.googleapis.com/css2?family=Geist+Mono:wght@100..900&display=swap': '/* latin */\n@font-face { font-family: "Geist Mono"; font-style: normal; font-weight: 100 900; src: local("Courier New"); }',
};
