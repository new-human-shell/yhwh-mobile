(() => {
  'use strict';
  const host=window.SettingsHost;
  Workshop.setup({
    name:host.name(),
    places:{home:'My tools in the agent screen'},
    metrics:{screenWidth:'Screen width in dp',screenHeight:'Screen height in dp',day:'Day of month',hour:'Local hour on render'},
    read:()=>({screenWidth:window.innerWidth,screenHeight:window.innerHeight,day:new Date().getDate(),hour:new Date().getHours()}),
    options:{
      accent:'color',theme:['ocean','forest','plum','black'],showArt:[true,false],showGreeting:[true,false],
      showDate:[true,false],showClock:[true,false],clock24:[true,false],homeFirst:[true,false],showProgress:[true,false],
      headingSize:{min:20,max:44},buttonSize:{min:46,max:86},iconSize:{min:16,max:32},labelSize:{min:13,max:23}
    },
    apply:options=>host.apply(JSON.stringify(options)),
    actions:{done:{label:'Return to YHWH to see your changes',run:()=>host.close()}},

  });
})();
