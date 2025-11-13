// extension.js
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    // Create output channel immediately
    const outputChannel = vscode.window.createOutputChannel('Angular Translation Navigator');
    outputChannel.appendLine('=== Angular Translation Navigator Started ===');
    outputChannel.appendLine(`Activation time: ${new Date().toISOString()}`);
    outputChannel.show();

    console.log('Angular Translation Navigator is now active!');

    // Show a notification to confirm activation
    vscode.window.showInformationMessage('Angular Translation Navigator is now active!');

    // Register the main navigation command
    let disposable = vscode.commands.registerCommand('angular-translate-navigator.goToTranslation', async function () {
        const editor = vscode.window.activeTextEditor;

        if (!editor) {
            vscode.window.showErrorMessage('No active editor found!');
            return;
        }

        const document = editor.document;
        const selection = editor.selection;
        const position = editor.selection.active;

        // Get the word at cursor position or selected text
        let translationKey = '';

        if (!selection.isEmpty) {
            translationKey = document.getText(selection);
        } else {
            const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
            if (wordRange) {
                translationKey = document.getText(wordRange);
            }
        }

        if (!translationKey) {
            vscode.window.showErrorMessage('No translation key found at cursor position!');
            return;
        }

        // Clean up the key
        translationKey = translationKey.replace(/['"]/g, '');

        outputChannel.appendLine(`Looking for translation key: ${translationKey}`);

        // Show language picker
        await showLanguagePickerAndNavigate(translationKey, outputChannel);
    });

    // Register code lens provider
    let codeLensProvider = vscode.languages.registerCodeLensProvider(
        { scheme: 'file', language: 'html' },
        new TranslationCodeLensProvider()
    );

    // Register hover provider
    let hoverProvider = vscode.languages.registerHoverProvider(
        { scheme: 'file', language: 'html' },
        new TranslationHoverProvider(outputChannel)
    );

    // Register definition provider for Ctrl+Click
    let definitionProvider = vscode.languages.registerDefinitionProvider(
        { scheme: 'file', language: 'html' },
        new TranslationDefinitionProvider(outputChannel)
    );

    context.subscriptions.push(disposable, codeLensProvider, hoverProvider, definitionProvider);
}

/**
 * Get translation file paths from settings
 */
function getTranslationFilePaths() {
    const config = vscode.workspace.getConfiguration('angularTranslationNavigator');
    const translationFiles = config.get('translationFiles', []);

    if (translationFiles.length === 0) {
        // Default fallback
        return [
            { language: 'French', path: 'fr.json' },
            { language: 'English', path: 'en.json' },
            { language: 'Arabic', path: 'ar.json' }
        ];
    }

    return translationFiles;
}

/**
 * Resolve translation file path relative to workspace
 */
function resolveTranslationPath(relativePath) {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
        return null;
    }
    return path.join(workspaceFolder.uri.fsPath, relativePath);
}

/**
 * Show language picker and navigate to selected translation
 */
async function showLanguagePickerAndNavigate(translationKey, outputChannel) {
    const translationFiles = getTranslationFilePaths();
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];

    if (!workspaceFolder) {
        vscode.window.showErrorMessage('No workspace folder found!');
        return;
    }

    // Check which files exist and contain the key
    const availableFiles = [];

    for (const fileConfig of translationFiles) {
        const fullPath = resolveTranslationPath(fileConfig.path);

        if (fullPath && fs.existsSync(fullPath)) {
            try {
                const content = fs.readFileSync(fullPath, 'utf8');
                const translations = JSON.parse(content);
                const value = getNestedProperty(translations, translationKey);

                if (value !== undefined) {
                    availableFiles.push({
                        label: `$(globe) ${fileConfig.language}`,
                        description: fileConfig.path,
                        detail: `Translation: "${value}"`,
                        path: fullPath,
                        language: fileConfig.language,
                        value: value
                    });
                } else {
                    availableFiles.push({
                        label: `$(warning) ${fileConfig.language}`,
                        description: fileConfig.path,
                        detail: `Translation key not found`,
                        path: fullPath,
                        language: fileConfig.language,
                        value: null
                    });
                }
            } catch (error) {
                outputChannel.appendLine(`Error reading ${fileConfig.path}: ${error.message}`);
            }
        } else {
            availableFiles.push({
                label: `$(error) ${fileConfig.language}`,
                description: fileConfig.path,
                detail: `File not found`,
                path: fullPath,
                language: fileConfig.language,
                value: null
            });
        }
    }

    if (availableFiles.length === 0) {
        vscode.window.showErrorMessage('No translation files configured or found!');
        return;
    }

    // Show quick pick
    const selected = await vscode.window.showQuickPick(availableFiles, {
        placeHolder: `Select language file to navigate to "${translationKey}"`,
        matchOnDescription: true,
        matchOnDetail: true
    });

    if (selected && selected.value !== null) {
        outputChannel.appendLine(`User selected: ${selected.language} (${selected.description})`);
        await navigateToTranslation(translationKey, selected.path, outputChannel);
    } else if (selected) {
        vscode.window.showWarningMessage(`Translation key "${translationKey}" not found in ${selected.language}`);
    }
}

/**
 * Navigate to translation in specific file
 */
async function navigateToTranslation(translationKey, translationFilePath, outputChannel) {
    try {
        outputChannel.appendLine(`Opening file: ${translationFilePath}`);

        // Read and parse the translation file
        const translationContent = fs.readFileSync(translationFilePath, 'utf8');
        const translations = JSON.parse(translationContent);

        // Verify the key exists
        const translationValue = getNestedProperty(translations, translationKey);

        if (translationValue === undefined) {
            vscode.window.showWarningMessage(`Translation key "${translationKey}" not found!`);
            return;
        }

        outputChannel.appendLine(`Found translation: ${translationKey} = "${translationValue}"`);

        // Open the translation file
        const document = await vscode.workspace.openTextDocument(translationFilePath);
        const editor = await vscode.window.showTextDocument(document);

        // Find the line containing the translation key
        const text = document.getText();
        const lines = text.split('\n');

        const keyParts = translationKey.split('.');
        const lastKeyPart = keyParts[keyParts.length - 1];

        let targetLine = -1;
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes(`"${lastKeyPart}"`)) {
                targetLine = i;
                break;
            }
        }

        if (targetLine !== -1) {
            const position = new vscode.Position(targetLine, 0);
            const range = new vscode.Range(position, position);
            editor.selection = new vscode.Selection(position, position);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenter);

            const lineRange = document.lineAt(targetLine).range;
            editor.selection = new vscode.Selection(lineRange.start, lineRange.end);

            vscode.window.showInformationMessage(`Found: "${translationValue}"`);
        }

    } catch (error) {
        const errorMsg = `Error: ${error.message}`;
        outputChannel.appendLine(`ERROR: ${errorMsg}`);
        vscode.window.showErrorMessage(errorMsg);
    }
}

function getNestedProperty(obj, path) {
    return path.split('.').reduce((current, key) => {
        return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
}

class TranslationCodeLensProvider {
    provideCodeLenses(document, token) {
        const codeLenses = [];
        const text = document.getText();
        const lines = text.split('\n');

        const translationKeyRegex = /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/g;

        lines.forEach((line, lineIndex) => {
            let match;
            while ((match = translationKeyRegex.exec(line)) !== null) {
                const startPos = new vscode.Position(lineIndex, match.index);
                const endPos = new vscode.Position(lineIndex, match.index + match[0].length);
                const range = new vscode.Range(startPos, endPos);

                const codeLens = new vscode.CodeLens(range, {
                    title: "Go to translation",
                    command: "angular-translate-navigator.goToTranslation",
                    arguments: []
                });
                codeLenses.push(codeLens);
            }
        });

        return codeLenses;
    }
}

class TranslationHoverProvider {
    constructor(outputChannel) {
        this.outputChannel = outputChannel;
    }

    provideHover(document, position, token) {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
        if (!wordRange) {
            return null;
        }

        const translationKey = document.getText(wordRange);
        const translationFiles = getTranslationFilePaths();

        const hoverContent = [`**Translation Key:** \`${translationKey}\``, ''];
        let foundAny = false;

        for (const fileConfig of translationFiles) {
            const fullPath = resolveTranslationPath(fileConfig.path);

            if (fullPath && fs.existsSync(fullPath)) {
                try {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    const translations = JSON.parse(content);
                    const value = getNestedProperty(translations, translationKey);

                    if (value !== undefined) {
                        hoverContent.push(`**${fileConfig.language}** (\`${fileConfig.path}\`): "${value}"`);
                        foundAny = true;
                    }
                } catch (error) {
                    this.outputChannel.appendLine(`Error reading ${fileConfig.path}: ${error.message}`);
                }
            }
        }

        if (foundAny) {
            hoverContent.push('');
            hoverContent.push('---');
            hoverContent.push('💡 **Ctrl+Click** to choose language and navigate');
            return new vscode.Hover(hoverContent);
        }

        return null;
    }
}

class TranslationDefinitionProvider {
    constructor(outputChannel) {
        this.outputChannel = outputChannel;
    }

    provideDefinition(document, position, token) {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
        if (!wordRange) {
            return null;
        }

        const translationKey = document.getText(wordRange);
        this.outputChannel.appendLine(`Ctrl+Click detected for key: ${translationKey}`);

        const translationFiles = getTranslationFilePaths();
        const locations = [];

        for (const fileConfig of translationFiles) {
            const fullPath = resolveTranslationPath(fileConfig.path);

            if (!fullPath || !fs.existsSync(fullPath)) {
                continue;
            }

            try {
                const content = fs.readFileSync(fullPath, 'utf8');
                const translations = JSON.parse(content);
                const value = getNestedProperty(translations, translationKey);

                if (value === undefined) {
                    continue;
                }

                // Find exact position in file
                const lines = content.split('\n');
                const keyParts = translationKey.split('.');
                const lastKeyPart = keyParts[keyParts.length - 1];

                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i];
                    const keyMatch = line.match(new RegExp(`"(${lastKeyPart})"\\s*:`));
                    if (keyMatch) {
                        const uri = vscode.Uri.file(fullPath);
                        const pos = new vscode.Position(i, keyMatch.index + 1);
                        locations.push(new vscode.Location(uri, pos));
                        this.outputChannel.appendLine(`Found in ${fileConfig.language}: line ${i + 1}`);
                        break;
                    }
                }
            } catch (error) {
                this.outputChannel.appendLine(`Error in ${fileConfig.path}: ${error.message}`);
            }
        }

        // Return all locations - VSCode will show a picker if multiple locations found
        return locations.length > 0 ? locations : null;
    }
}

function deactivate() { }

module.exports = {
    activate,
    deactivate
};