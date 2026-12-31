#!/bin/bash
# Copia local de la API para probarla con Node (queda en pruebas/api.mjs, ignorada por git)
cd "$(dirname "$0")/.." && sed "s#'../../public/logica.js'#'../public/logica.js'#" "functions/api/[[path]].js" > pruebas/api.mjs
