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
        ]}},
      {ask:'Rename the agent button when connected and give it a second line. Use Climb Sinai when signed out.',
        tool:{title:'Summit',place:'home',ui:[
          {target:'agent',when:'connected',title:'/mnt/sinai',subtitle:'Talk to YHWH',size:26,subtitleSize:13},
          {target:'agent',when:'disconnected',title:'Climb Sinai',subtitle:'Connect now',size:24,subtitleSize:13}
        ],blocks:[]}},
      {ask:'Put a full-width shortcut to bookmarked folders above the Welcome question and switch its colors at night.',
        tool:{title:'Night trail',place:'home',ui:[
          {target:'extra1',action:'places',title:'My folders',subtitle:'Open bookmarks',width:'full',align:'left',size:22,order:35,padding:14},
          {target:'extra1',when:'night',title:'My folders',background:'#1c203d',color:'#f6d889',borderColor:'#ba9867'}
        ],blocks:[]}}
    ]
  });
})();
