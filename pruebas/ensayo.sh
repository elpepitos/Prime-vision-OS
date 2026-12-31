#!/bin/bash
# La app entera en el simulador, con imágenes de manos en vez de cámara.
OUT=$PWD/salida
git fetch -q --depth 1 origin web-prueba && mkdir -p web && git archive FETCH_HEAD | tar -x -C web || { echo "sin web"; exit 1; }
(cd web && python3 -m http.server 8099 > /dev/null 2>&1 &)
xcodebuild -project PrimeVision.xcodeproj -scheme PrimeVision -sdk iphonesimulator -configuration Debug -derivedDataPath simbuild CODE_SIGNING_ALLOWED=NO build > $OUT/simulador.log 2>&1
tail -3 $OUT/simulador.log
ID=$(xcrun simctl list devices available -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; print([x['udid'] for k in sorted(d) if 'iOS' in k for x in d[k] if x['name'].startswith('iPhone')][-1])")
xcrun simctl list devices available | grep $ID | tee $OUT/simulador.txt
xcrun simctl boot $ID; xcrun simctl bootstatus $ID -b > /dev/null
xcrun simctl install $ID simbuild/Build/Products/Debug-iphonesimulator/PrimeVision.app
xcrun simctl privacy $ID grant microphone com.elpepitos.primevision
# Para el permiso de voz no hay orden: se anota donde lo anotaría el sistema.
TCC=$HOME/Library/Developer/CoreSimulator/Devices/$ID/data/Library/TCC/TCC.db
sqlite3 "$TCC" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, flags) VALUES ('kTCCServiceSpeechRecognition','com.elpepitos.primevision',0,2,4,1,0);" 2>&1 | tee -a $OUT/simulador.txt
sqlite3 "$TCC" "SELECT service, client, auth_value FROM access;" >> $OUT/simulador.txt
xcrun simctl spawn $ID launchctl stop com.apple.tccd
bash pruebas/voces.sh
for guion in ${GUIONES:-dedos webs}; do
  xcrun simctl terminate $ID com.elpepitos.primevision 2>/dev/null
  rm -f /tmp/$guion.json
  SIMCTL_CHILD_PRIME_FOTOS=$OUT SIMCTL_CHILD_PRIME_RITMO=$([ $guion = dedos ] && echo 60 || echo 25) SIMCTL_CHILD_PRIME_MANOS=$PWD/salida/$(cat pruebas/guiones/$guion.manos).jsonl SIMCTL_CHILD_PRIME_VOZ=$PWD/pruebas/ordenes.wav SIMCTL_CHILD_PRIME_URL=${DIRECCION:-http://localhost:8099/} SIMCTL_CHILD_PRIME_ENSAYO=$PWD/pruebas/$(cat pruebas/guiones/$guion.manos) SIMCTL_CHILD_PRIME_GUION=$PWD/pruebas/guiones/$guion.js SIMCTL_CHILD_PRIME_SALIDA=/tmp/$guion.json \
    xcrun simctl launch --stdout=/tmp/$guion.out --stderr=/tmp/$guion.err $ID com.elpepitos.primevision
  for i in $(seq 1 100); do
    [ $((i % 2)) = 0 ] && xcrun simctl io $ID screenshot --type=jpeg $OUT/$guion-$i.jpg > /dev/null 2>&1
    [ -f /tmp/$guion.json ] && break
    sleep 2
  done
  xcrun simctl io $ID screenshot --type=jpeg $OUT/$guion-fin.jpg > /dev/null 2>&1
  cp /tmp/$guion.json $OUT/ 2>/dev/null; tail -c 4000 /tmp/$guion.err > $OUT/$guion.err.txt
done
xcrun simctl spawn $ID log show --last 10m --style compact --predicate 'process == "PrimeVision"' 2>/dev/null | grep -iE "error|fault|speech|kLSR|kAF" | grep -v WebKit | tail -80 > $OUT/sistema.txt
ls -la $OUT
