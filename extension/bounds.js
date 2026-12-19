function measureBoard(expectedUrl){
 if(expectedUrl&&location.href!==expectedUrl)throw Error('Game tab navigated.')
 if(location.origin!=='https://app.roll20.net'||!/^\/editor(\/|$)/.test(location.pathname))return null
 const width=innerWidth,height=innerHeight
 const visible=element=>{
  const style=getComputedStyle(element)
  return style.visibility==='visible' && style.display!=='none' && Number(style.opacity)>0
 }
 const boards=[]
 for(const element of document.querySelectorAll('canvas, #editor-wrapper, #babylon-wrapper, #large-tabletop')){
  if(!visible(element))continue
  let {left,top,right,bottom}=element.getBoundingClientRect()
  left=Math.max(0,left);top=Math.max(0,top);right=Math.min(width,right);bottom=Math.min(height,bottom)
  for(let parent=element.parentElement;parent;parent=parent.parentElement){
   if(!visible(parent)){right=0;break}
   const style=getComputedStyle(parent),box=parent.getBoundingClientRect()
   if(style.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right)}
   if(style.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom)}
  }
  if(right-left>=width*.35 && bottom-top>=height*.4 && left<width*.3)
   boards.push({left,top,right,bottom,area:(right-left)*(bottom-top),canvas:element.tagName==='CANVAS'})
 }
 const board=boards.sort((a,b)=>Number(b.canvas)-Number(a.canvas)||b.area-a.area)[0]
 if(!board)return null
 for(const panel of document.querySelectorAll('#rightsidebar, #sidebar, #sidebar-wrapper, #textchat, [role="complementary"]')){
  if(!visible(panel))continue
  const box=panel.getBoundingClientRect()
  if(box.left>0 && box.right>=width*.85 && box.height>height*.35 && box.width>80)
   board.right=Math.min(board.right,box.left)
 }
 if(board.right-board.left<100 || board.bottom-board.top<80)return null
 return {width,height,left:board.left,top:board.top,right:board.right,bottom:board.bottom}
}

// Chrome centers the source inside the video frame when aspect ratios differ.
function videoBounds(box,w,h,letterbox=true){
 if(!box)return null
 const scale=Math.min(w/box.width,h/box.height)
 const sx=letterbox?scale:w/box.width,sy=letterbox?scale:h/box.height
 const x=letterbox?(w-box.width*sx)/2:0,y=letterbox?(h-box.height*sy)/2:0
 const left=Math.ceil(x+box.left*sx),top=Math.ceil(y+box.top*sy)
 return [left,top,Math.floor(x+box.right*sx)-left,Math.floor(y+box.bottom*sy)-top]
}
