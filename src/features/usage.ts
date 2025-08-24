export interface UsageFeature {
  enabled: boolean;
  showCost: boolean;
  showTokens: boolean;
  showBurnRate: boolean;
  showSession: boolean;
  showProgressBar: boolean;
  // Show DeepSeek account balance if environment variable is present
  showBalance?: boolean;
}

export function generateUsageBashCode(
  config: UsageFeature,
  colors: boolean
): string {
  if (!config.enabled) return "";

  const colorCode = colors
    ? `
# ---- usage colors ----
usage_color() { if [ "$use_color" -eq 1 ]; then printf '\\033[38;5;189m'; fi; }  # lavender
cost_color() { if [ "$use_color" -eq 1 ]; then printf '\\033[38;5;222m'; fi; }   # light gold
burn_color() { if [ "$use_color" -eq 1 ]; then printf '\\033[38;5;220m'; fi; }   # bright gold
balance_color() {
  # Dynamic color by remaining balance thresholds
  local bal=\${1:-}
  local CLR='38;5;108' # default green
  if [ -n "$bal" ]; then
    # Use numeric compare, fallback to string compare if needed
    bal_int=\${bal%.*}
    if [ "$bal_int" -le 5 ] 2>/dev/null; then CLR='38;5;203'; # red
    elif [ "$bal_int" -le 20 ] 2>/dev/null; then CLR='38;5;221'; # yellow
    else CLR='38;5;108'; fi # green
  fi
  if [ "$use_color" -eq 1 ]; then printf '\\033[%sm' "$CLR"; fi
}
session_color() {
  rem_pct=$(( 100 - session_pct ))
  if   (( rem_pct <= 10 )); then SCLR='38;5;210'  # light pink
  elif (( rem_pct <= 25 )); then SCLR='38;5;228'  # light yellow  
  else                          SCLR='38;5;194'; fi  # light green
  if [ "$use_color" -eq 1 ]; then printf '\\033[%sm' "$SCLR"; fi
}
`
    : `
usage_color() { :; }
cost_color() { :; }
burn_color() { :; }
balance_color() { :; }
session_color() { :; }
`;

  return `${colorCode}
# ---- ccusage integration ----
session_txt=""; session_pct=0; session_bar=""
cost_usd=""; cost_per_hour=""; tpm=""; tot_tokens=""
balance_usd=""

if command -v jq >/dev/null 2>&1; then
  # Implement file-based locking to prevent concurrent executions
  LOCK_FILE="/tmp/ccusage_statusline.lock"
  LOCK_PID_FILE="/tmp/ccusage_statusline.pid"
  
  # Function to check if process is still running
  is_process_running() {
    local pid=$1
    if [ -z "$pid" ]; then return 1; fi
    # Check if process exists (works on Linux, macOS, BSD)
    kill -0 "$pid" 2>/dev/null
  }
  
  # Try to acquire lock
  if mkdir "$LOCK_FILE" 2>/dev/null; then
    # Lock acquired, save our PID
    echo $$ > "$LOCK_PID_FILE"
    
    # Run ccusage with timeout
    if command -v timeout >/dev/null 2>&1; then
      blocks_output=$(timeout 3s npx ccusage@latest blocks --json 2>/dev/null || timeout 3s ccusage blocks --json 2>/dev/null)
    elif command -v gtimeout >/dev/null 2>&1; then
      # macOS with coreutils installed
      blocks_output=$(gtimeout 3s npx ccusage@latest blocks --json 2>/dev/null || gtimeout 3s ccusage blocks --json 2>/dev/null)
    else
      # Fallback: use background process with sleep-based timeout
      (npx ccusage@latest blocks --json 2>/dev/null || ccusage blocks --json 2>/dev/null) &
      ccusage_pid=$!
      sleep 3
      if kill -0 "$ccusage_pid" 2>/dev/null; then
        kill "$ccusage_pid" 2>/dev/null
        blocks_output=""
      else
        wait "$ccusage_pid"
        blocks_output=$(cat)
      fi
    fi
    
    # Clean up lock
    rm -f "$LOCK_PID_FILE" 2>/dev/null
    rmdir "$LOCK_FILE" 2>/dev/null
  else
    # Lock exists, check if it's stale
    if [ -f "$LOCK_PID_FILE" ]; then
      old_pid=$(cat "$LOCK_PID_FILE" 2>/dev/null)
      if ! is_process_running "$old_pid"; then
        # Stale lock, clean it up
        rm -f "$LOCK_PID_FILE" 2>/dev/null
        rmdir "$LOCK_FILE" 2>/dev/null
      fi
    fi
    # Skip ccusage call to prevent pile-up
    blocks_output=""
  fi
  if [ -n "$blocks_output" ]; then
    active_block=$(echo "$blocks_output" | jq -c '.blocks[] | select(.isActive == true)' 2>/dev/null | head -n1)
    if [ -n "$active_block" ]; then${
      config.showCost
        ? `
      cost_usd=$(echo "$active_block" | jq -r '.costUSD // empty')
      cost_per_hour=$(echo "$active_block" | jq -r '.burnRate.costPerHour // empty')`
        : ""
    }${
    config.showTokens
      ? `
      tot_tokens=$(echo "$active_block" | jq -r '.totalTokens // empty')`
      : ""
  }${
    config.showBurnRate
      ? `
      tpm=$(echo "$active_block" | jq -r '.burnRate.tokensPerMinute // empty')`
      : ""
  }${
    config.showSession || config.showProgressBar
      ? `
      
      # Session time calculation
      reset_time_str=$(echo "$active_block" | jq -r '.usageLimitResetTime // .endTime // empty')
      start_time_str=$(echo "$active_block" | jq -r '.startTime // empty')
      
      if [ -n "$reset_time_str" ] && [ -n "$start_time_str" ]; then
        start_sec=$(to_epoch "$start_time_str"); end_sec=$(to_epoch "$reset_time_str"); now_sec=$(date +%s)
        total=$(( end_sec - start_sec )); (( total<1 )) && total=1
        elapsed=$(( now_sec - start_sec )); (( elapsed<0 ))&&elapsed=0; (( elapsed>total ))&&elapsed=$total
        session_pct=$(( elapsed * 100 / total ))
        remaining=$(( end_sec - now_sec )); (( remaining<0 )) && remaining=0
        rh=$(( remaining / 3600 )); rm=$(( (remaining % 3600) / 60 ))
        end_hm=$(fmt_time_hm "$end_sec")${
          config.showSession
            ? `
        session_txt="$(printf '%dh %dm until reset at %s (%d%%)' "$rh" "$rm" "$end_hm" "$session_pct")"`
            : ""
        }${
          config.showProgressBar
            ? `
        session_bar=$(progress_bar "$session_pct" 10)`
            : ""
        }
      fi`
      : ""
  }
    fi
  fi
fi

# ---- DeepSeek balance (optional) ----
if ${config.showBalance ? "true" : "false"}; then
  # Use ANTHROPIC_AUTH_TOKEN (same as DeepSeek API key)
  if [ -n "$ANTHROPIC_AUTH_TOKEN" ]; then
    CACHE_DIR="$HOME/.claude/.cache"
    mkdir -p "$CACHE_DIR" 2>/dev/null
    BAL_CACHE="$CACHE_DIR/deepseek_balance.json"
    BAL_CACHE_TTL=60
    BAL_LOCK_DIR="/tmp/deepseek_balance.lock"
    BAL_PID_FILE="/tmp/deepseek_balance.pid"
    
    # Debug log
    echo "[$(date)] DeepSeek balance check - token available: YES" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null

    # Use cache if fresh
    use_cache=false
    if [ -f "$BAL_CACHE" ]; then
      now=$(date +%s)
      mod=$(date -r "$BAL_CACHE" +%s 2>/dev/null || stat -c %Y "$BAL_CACHE" 2>/dev/null)
      if [ -n "$mod" ] && [ $(( now - mod )) -lt $BAL_CACHE_TTL ]; then
        use_cache=true
        echo "[$(date)] Using cached balance data" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
      fi
    fi

    if [ "$use_cache" != true ]; then
      if mkdir "$BAL_LOCK_DIR" 2>/dev/null; then
        echo $$ > "$BAL_PID_FILE"
        echo "[$(date)] Fetching balance from DeepSeek API..." >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
        
        # Fetch with timeout
        if command -v timeout >/dev/null 2>&1; then
          timeout 2s curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" https://api.deepseek.com/user/balance \\
            2>>"$HOME/.claude/deepseek_debug.log" | jq . 2>/dev/null > "$BAL_CACHE" || true
        elif command -v gtimeout >/dev/null 2>&1; then
          gtimeout 2s curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" https://api.deepseek.com/user/balance \\
            2>>"$HOME/.claude/deepseek_debug.log" | jq . 2>/dev/null > "$BAL_CACHE" || true
        else
          # Fallback without timeout
          curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" https://api.deepseek.com/user/balance \\
            2>>"$HOME/.claude/deepseek_debug.log" | jq . 2>/dev/null > "$BAL_CACHE" || true
        fi
        
        if [ -f "$BAL_CACHE" ] && [ -s "$BAL_CACHE" ]; then
          echo "[$(date)] API response saved to cache" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
          cat "$BAL_CACHE" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
        else
          echo "[$(date)] API request failed or empty response" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
        fi
        
        rm -f "$BAL_PID_FILE" 2>/dev/null
        rmdir "$BAL_LOCK_DIR" 2>/dev/null
      fi
    fi

    if [ -f "$BAL_CACHE" ]; then
      # Parse DeepSeek API response structure: balance_infos[0].total_balance
      raw_bal=$(jq -r '.balance_infos[0].total_balance // empty' "$BAL_CACHE" 2>/dev/null)
      echo "[$(date)] Parsed balance: $raw_bal" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
      if [ -n "$raw_bal" ] && [ "$raw_bal" != "null" ]; then
        # Strip non-numeric (keep dot)
        balance_usd=$(echo "$raw_bal" | sed 's/[^0-9\\.]//g')
        echo "[$(date)] Final balance_usd: $balance_usd" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
      fi
    fi
  else
    echo "[$(date)] DeepSeek balance check - ANTHROPIC_AUTH_TOKEN not set" >> "$HOME/.claude/deepseek_debug.log" 2>/dev/null
  fi
fi`;
}

export function generateUsageUtilities(): string {
  return `
# ---- time helpers ----
to_epoch() {
  ts="$1"
  if command -v gdate >/dev/null 2>&1; then gdate -d "$ts" +%s 2>/dev/null && return; fi
  date -u -j -f "%Y-%m-%dT%H:%M:%S%z" "\${ts/Z/+0000}" +%s 2>/dev/null && return
  python3 - "$ts" <<'PY' 2>/dev/null
import sys, datetime
s=sys.argv[1].replace('Z','+00:00')
print(int(datetime.datetime.fromisoformat(s).timestamp()))
PY
}

fmt_time_hm() {
  epoch="$1"
  if date -r 0 +%s >/dev/null 2>&1; then date -r "$epoch" +"%H:%M"; else date -d "@$epoch" +"%H:%M"; fi
}

progress_bar() {
  pct="\${1:-0}"; width="\${2:-10}"
  [[ "$pct" =~ ^[0-9]+$ ]] || pct=0; ((pct<0))&&pct=0; ((pct>100))&&pct=100
  filled=$(( pct * width / 100 )); empty=$(( width - filled ))
  printf '%*s' "$filled" '' | tr ' ' '='
  printf '%*s' "$empty" '' | tr ' ' '-'
}`;
}

export function generateUsageDisplayCode(
  config: UsageFeature,
  _colors: boolean,
  emojis: boolean
): string {
  if (!config.enabled) return "";

  let displayCode = "";

  if (config.showSession) {
    const sessionEmoji = emojis ? "⌛" : "session:";
    displayCode += `
# session time
if [ -n "$session_txt" ]; then
  printf '  ${sessionEmoji} %s%s%s' "$(session_color)" "$session_txt" "$(rst)"${
      config.showProgressBar
        ? `
  printf '  %s[%s]%s' "$(session_color)" "$session_bar" "$(rst)"`
        : ""
    }
fi`;
  }

  if (config.showCost) {
    const costEmoji = emojis ? "💵" : "$";
    displayCode += `
# cost
if [ -n "$cost_usd" ] && [[ "$cost_usd" =~ ^[0-9.]+$ ]]; then
  if [ -n "$cost_per_hour" ] && [[ "$cost_per_hour" =~ ^[0-9.]+$ ]]; then
    printf '  ${costEmoji} %s$%.2f ($%.2f/h)%s' "$(cost_color)" "$cost_usd" "$cost_per_hour" "$(rst)"
  else
    printf '  ${costEmoji} %s$%.2f%s' "$(cost_color)" "$cost_usd" "$(rst)"
  fi
fi`;
  }

  if (config.showTokens) {
    const tokenEmoji = emojis ? "📊" : "tok:";
    displayCode += `
# tokens
if [ -n "$tot_tokens" ] && [[ "$tot_tokens" =~ ^[0-9]+$ ]]; then
  if [ -n "$tpm" ] && [[ "$tpm" =~ ^[0-9.]+$ ]] && ${
    config.showBurnRate ? "true" : "false"
  }; then
    printf '  ${tokenEmoji} %s%s tok (%.0f tpm)%s' "$(usage_color)" "$tot_tokens" "$tpm" "$(rst)"
  else
    printf '  ${tokenEmoji} %s%s tok%s' "$(usage_color)" "$tot_tokens" "$(rst)"
  fi
fi`;
  }

  return displayCode;
}
