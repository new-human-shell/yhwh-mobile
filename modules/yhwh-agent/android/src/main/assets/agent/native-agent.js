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
    examples:[
      {ask:'Add a 24-hour clock, date and day progress bar to my welcome screen. Put the home shortcut first.',
        tool:{title:'Day clock',place:'home',options:{showDate:true,showClock:true,showProgress:true,clock24:true,homeFirst:true},blocks:[
          {type:'text',text:'The clock and day progress update every minute on the welcome screen.'},
          {type:'button',label:'Return to YHWH',action:'done',args:{}}
        ]}},
      {ask:'Use a dark forest theme on Welcome and menus, with mint accents, big icons and larger labels.',
        tool:{title:'Forest reader',place:'home',options:{theme:'forest',accent:'#BDE7A3',headingSize:38,
          buttonSize:69,iconSize:28,labelSize:20},blocks:[
          {type:'text',text:'Your original colors and control sizes come back when you switch this off.'},
          {type:'button',label:'Return to YHWH',action:'done',args:{}}
        ]}}
    ]
  });
})();
