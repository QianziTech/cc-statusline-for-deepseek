import inquirer from "inquirer";

export interface StatuslineConfig {
  features: string[];
  runtime: "bash" | "python" | "node";
  colors: boolean;
  theme: "minimal" | "detailed" | "compact";
  ccusageIntegration: boolean;
  logging: boolean;
  customEmojis: boolean;
}

export async function collectConfiguration(): Promise<StatuslineConfig> {
  console.log(
    "🚀 Welcome to cc-statusline! Let's create your custom Claude Code statusline.\n"
  );
  console.log(
    "✨ All features are enabled by default. Use ↑/↓ arrows to navigate, SPACE to toggle, ENTER to continue.\n"
  );

  const config = await inquirer.prompt([
    {
      type: "checkbox",
      name: "features",
      message: "Select statusline features (scroll down for more options):",
      choices: [
        { name: "📁 Working Directory", value: "directory", checked: true },
        { name: "🌿 Git Branch", value: "git", checked: true },
        { name: "🤖 Model Name & Version", value: "model", checked: true },
        { name: "🧠 Context Remaining", value: "context", checked: true },
        { name: "💵 Usage & Cost", value: "usage", checked: true },
        { name: "⌛ Session Time Remaining", value: "session", checked: true },
        { name: "📊 Token Statistics", value: "tokens", checked: true },
        { name: "⚡ Burn Rate (tokens/min)", value: "burnrate", checked: true },
        {
          name: "💳 DeepSeek Balance",
          value: "deepseek_balance",
          checked: true,
        },
      ],
      validate: (answer: string[]) => {
        if (answer.length < 1) {
          return "You must choose at least one feature.";
        }
        return true;
      },
      pageSize: 10,
    },
    {
      type: "confirm",
      name: "colors",
      message: "\n🎨 Enable modern color scheme and emojis?",
      default: true,
    },
    {
      type: "confirm",
      name: "logging",
      message: "\n📝 Enable debug logging to .claude/statusline.log?",
      default: false,
    },
  ]);

  // Set intelligent defaults
  return {
    features: config.features,
    runtime: "bash",
    colors: config.colors,
    theme: "detailed",
    ccusageIntegration: true, // Always enabled since npx works
    logging: config.logging,
    customEmojis: false,
  } as StatuslineConfig;
}

export function displayConfigSummary(config: StatuslineConfig): void {
  console.log("\n✅ Configuration Summary:");
  console.log(`   Runtime: ${config.runtime}`);
  console.log(`   Theme: ${config.theme}`);
  console.log(`   Colors: ${config.colors ? "✅" : "❌"}`);
  console.log(`   Features: ${config.features.join(", ")}`);

  if (config.ccusageIntegration) {
    console.log("   📊 ccusage integration enabled");
  }

  if (config.logging) {
    console.log("   📝 Debug logging enabled");
  }

  console.log("");
}
