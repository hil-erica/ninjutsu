@echo off
setlocal
rem Set the deployed URL and change the sample IDs. Use ; between remote IDs.
rem Enter application credentials on the Setup page.
set "BASEURL=https://hil-erica.github.io/ninjutsu/kagebunshin.html"
set "REMOTEID=robot1;robot2"
start "" "%BASEURL%?myuserid=operator&myroomid=demo&remoteuserid=%REMOTEID%&capturesize=720"
