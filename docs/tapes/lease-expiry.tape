# vhs docs/tapes/lease-expiry.tape   (run from the repository root)
Output "dist/video/lease-expiry.gif"
Output "dist/video/lease-expiry.mp4"
Set Shell "bash"
Set FontSize 16
Set Width 1100
Set Height 1080
Set Padding 24
Set Theme "Dracula"
Set TypingSpeed 35ms
Env PS1 "$ "

Type "# the agent takes the right to deploy, then crashes (hold: 6s here, 10 min by default)" Enter
Sleep 1s
Type "./scripts/demo-lease-expiry.sh 6 | grep -v '^(exit'" Enter
Sleep 16s
