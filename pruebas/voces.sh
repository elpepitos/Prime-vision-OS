#!/bin/bash
# Una voz del Mac dice las órdenes, para que el oído de la app las escuche.
say -v '?' | grep -E "es_" > salida/voces.txt
VOZ=$(grep -oE "^(Paulina|Mónica|Juan|Jorge|Diego)" salida/voces.txt | head -1)
say -v "${VOZ:-Paulina}" -o /tmp/ordenes.aiff "[[slnc 3000]] Jarvis, enciende la linterna. [[slnc 9000]] Jarvis, abre la calculadora. [[slnc 9000]] Jarvis, apaga la linterna. [[slnc 9000]] Jarvis, qué hora es. [[slnc 2200]] Jarvis, activa el modo Stark. [[slnc 9000]] Jarvis, abre el inicio. [[slnc 6000]]"
afconvert -f WAVE -d LEI16@44100 -c 1 /tmp/ordenes.aiff pruebas/ordenes.wav
afinfo pruebas/ordenes.wav | grep -E "duration|format" >> salida/voces.txt
