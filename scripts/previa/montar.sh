#!/usr/bin/env bash
# Monta a prévia navegável (dados fictícios) em _previa/: o app de verdade com o banco trocado por um em memória.
set -euo pipefail
cd "$(dirname "$0")/../.."
rm -rf _previa && mkdir -p _previa/lib
cp -r www/* _previa/
cp scripts/previa/banco-ficticio.js _previa/lib/supabase.js
echo "" > _previa/lib/capacitor.js
echo "window.VERSAO_APP = 0;" > _previa/versao.js
sed 's/<title>Financeiro Tavares<\/title>/<title>Financeiro Tavares · prévia com dados fictícios<\/title>/' www/index.html > _previa/index.html
echo "_previa/ pronta"
