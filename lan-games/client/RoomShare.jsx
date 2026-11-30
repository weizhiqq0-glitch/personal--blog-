export function RoomShare({game,code}){
 const url=location.origin+'/#'+game+(code?'?room='+code:'');return <details className="room-share"><summary>{code?'邀请朋友加入这个房间':'分享这个大厅'}</summary><p>同一网络的朋友扫码或点击链接即可进入，无需填写IP。私密房间凭链接/房间号加入，不表示身份认证。</p><img width="164" height="164" src={'/api/qr?url='+encodeURIComponent(url)} alt="本地生成的加入二维码"/><p><a href={url}>{url}</a></p><button onClick={async()=>{try{await navigator.clipboard.writeText(url);}catch{window.prompt('请手动复制地址',url);}}}>复制邀请链接</button></details>;
}
