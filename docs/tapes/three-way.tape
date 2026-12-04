# vhs docs/tapes/three-way.tape   (run from the repository root; needs the baton server for race and three-way: node archive/deploy-baton/server.ts)
# Terminal-only version of scripts/demo-three-way.sh: the third caller is a plain CLI process named "bot",
# not a Kiro agent (the real three-way run needs Kiro's chat window).
Output "dist/video/three-way.gif"
Output "dist/video/three-way.mp4"
Set Shell "bash"
Set FontSize 20
Set Width 1100
Set Height 700
Set Padding 24
Set Theme "Dracula"
Set TypingSpeed 35ms
Env PS1 "$ "

Hide
Type "cd archive/deploy-baton && T=deploy:web-$RANDOM && clear" Enter
Show
Type "# a person, a CI job and a bot ask at the same instant" Enter
Sleep 1s
Type "AT=$(( ($(date +%s) + 3) * 1000 ))" Enter
Type "(for n in ana ci:web bot; do node demo/race.ts --as $n --token $T --at $AT & done; wait)" Enter
Sleep 6s
Type "node bin/baton.ts status $T" Enter
Sleep 4s
