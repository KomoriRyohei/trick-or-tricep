# vhs docs/tapes/race.tape   (run from the repository root; needs the baton server for race and three-way: node archive/deploy-baton/server.ts)
Output "dist/video/race.gif"
Output "dist/video/race.mp4"
Set Shell "bash"
Set FontSize 20
Set Width 1100
Set Height 700
Set Padding 24
Set Theme "Dracula"
Set TypingSpeed 35ms
Env PS1 "$ "

Type "# two callers, the same instant, one right to deploy" Enter
Sleep 1s
Type "./scripts/demo-deploy-race.sh" Enter
Sleep 9s
