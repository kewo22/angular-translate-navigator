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
    outputChannel.show(); // This will make the channel visible immediately
    
    console.log('Angular Translation Navigator is now active!');
    
    // Show a notification to confirm activation
    vscode.window.showInformationMessage('Angular Translation Navigator is now active!');

    // Register the command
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
            // If text is selected, use the selection
            translationKey = document.getText(selection);
        } else {
            // If no selection, try to find the translation key at cursor position
            const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
            if (wordRange) {
                translationKey = document.getText(wordRange);
            }
        }

        if (!translationKey) {
            vscode.window.showErrorMessage('No translation key found at cursor position!');
            return;
        }

        // Clean up the key (remove quotes if present)
        translationKey = translationKey.replace(/['"]/g, '');

        console.log('Looking for translation key:', translationKey);
        outputChannel.appendLine(`Looking for translation key: ${translationKey}`);

        // Find and open the translation file
        await findAndOpenTranslation(translationKey, outputChannel);
    });

    // Register code lens provider for clickable translation keys
    let codeLensProvider = vscode.languages.registerCodeLensProvider(
        { scheme: 'file', language: 'html' },
        new TranslationCodeLensProvider()
    );

    // Register hover provider to show translation preview
    let hoverProvider = vscode.languages.registerHoverProvider(
        { scheme: 'file', language: 'html' },
        new TranslationHoverProvider()
    );

    // Register definition provider for Ctrl+Click functionality (Go to Definition)
    let definitionProvider = vscode.languages.registerDefinitionProvider(
        { scheme: 'file', language: 'html' },
        new TranslationDefinitionProvider(outputChannel)
    );

    context.subscriptions.push(disposable, codeLensProvider, hoverProvider, definitionProvider);
}

async function findAndOpenTranslation(translationKey, outputChannel) {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
        const errorMsg = 'No workspace folder found!';
        console.error(errorMsg);
        outputChannel.appendLine(`ERROR: ${errorMsg}`);
        vscode.window.showErrorMessage(errorMsg);
        return;
    }

    const translationFilePath = path.join(workspaceFolder.uri.fsPath, 'fr.json');
    outputChannel.appendLine(`Looking for translation file at: ${translationFilePath}`);
    
    try {
        // Check if the translation file exists
        if (!fs.existsSync(translationFilePath)) {
            const errorMsg = 'Translation file fr.json not found in root directory!';
            console.error(errorMsg);
            outputChannel.appendLine(`ERROR: ${errorMsg}`);
            vscode.window.showErrorMessage(errorMsg);
            return;
        }

        outputChannel.appendLine(`Translation file found, reading content...`);

        // Read and parse the translation file
        const translationContent = fs.readFileSync(translationFilePath, 'utf8');
        const translations = JSON.parse(translationContent);

        // Find the translation key in the nested object
        const translationValue = getNestedProperty(translations, translationKey);
        
        if (translationValue === undefined) {
            const warningMsg = `Translation key "${translationKey}" not found in fr.json!`;
            console.warn(warningMsg);
            outputChannel.appendLine(`WARNING: ${warningMsg}`);
            vscode.window.showWarningMessage(warningMsg);
            return;
        }

        outputChannel.appendLine(`Found translation: ${translationKey} = "${translationValue}"`);

        // Open the translation file
        const document = await vscode.workspace.openTextDocument(translationFilePath);
        const editor = await vscode.window.showTextDocument(document);

        // Find the line containing the translation key
        const text = document.getText();
        const lines = text.split('\n');
        
        // Look for the last part of the key (after the last dot)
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
            // Move cursor to the line and highlight it
            const position = new vscode.Position(targetLine, 0);
            const range = new vscode.Range(position, position);
            editor.selection = new vscode.Selection(position, position);
            editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
            
            // Highlight the entire line
            const lineRange = document.lineAt(targetLine).range;
            editor.selection = new vscode.Selection(lineRange.start, lineRange.end);
            
            vscode.window.showInformationMessage(`Found translation: "${translationValue}"`);
        } else {
            vscode.window.showWarningMessage(`Could not locate "${translationKey}" in the file structure!`);
        }

    } catch (error) {
        const errorMsg = `Error reading translation file: ${error.message}`;
        console.error(errorMsg, error);
        outputChannel.appendLine(`ERROR: ${errorMsg}`);
        outputChannel.appendLine(`Stack trace: ${error.stack}`);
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

        // Regular expression to match translation keys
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
    provideHover(document, position, token) {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
        if (!wordRange) {
            return null;
        }

        const translationKey = document.getText(wordRange);
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        
        if (!workspaceFolder) {
            return null;
        }

        const translationFilePath = path.join(workspaceFolder.uri.fsPath, 'fr.json');
        
        try {
            if (fs.existsSync(translationFilePath)) {
                const translationContent = fs.readFileSync(translationFilePath, 'utf8');
                const translations = JSON.parse(translationContent);
                const translationValue = getNestedProperty(translations, translationKey);
                
                if (translationValue !== undefined) {
                    return new vscode.Hover([
                        `**Translation Preview:**`,
                        `Key: \`${translationKey}\``,
                        `Value: \`${translationValue}\``,
                        ``,
                        `Click "Go to translation" to navigate to fr.json`
                    ]);
                }
            }
        } catch (error) {
            console.error('Error reading translation file:', error);
        }

        return null;
    }
}

class TranslationDefinitionProvider {
    constructor(outputChannel) {
        this.outputChannel = outputChannel;
    }

    provideDefinition(document, position, token) {
        // Check if the position is on a translation key
        const wordRange = document.getWordRangeAtPosition(position, /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/);
        if (!wordRange) {
            return null;
        }

        const translationKey = document.getText(wordRange);
        this.outputChannel.appendLine(`Ctrl+Click detected for key: ${translationKey}`);

        // Find the translation file and the specific location
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            return null;
        }

        const translationFilePath = path.join(workspaceFolder.uri.fsPath, 'fr.json');
        
        try {
            if (!fs.existsSync(translationFilePath)) {
                return null;
            }

            // Read and parse the translation file
            const translationContent = fs.readFileSync(translationFilePath, 'utf8');
            const translations = JSON.parse(translationContent);

            // Check if the translation key exists
            const translationValue = getNestedProperty(translations, translationKey);
            if (translationValue === undefined) {
                return null;
            }

            // Find the exact position in the JSON file
            const lines = translationContent.split('\n');
            const keyParts = translationKey.split('.');
            const lastKeyPart = keyParts[keyParts.length - 1];
            
            let targetLine = -1;
            let targetColumn = -1;
            
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                const keyMatch = line.match(new RegExp(`"(${lastKeyPart})"\\s*:`));
                if (keyMatch) {
                    targetLine = i;
                    targetColumn = keyMatch.index + 1; // Position after the opening quote
                    break;
                }
            }

            if (targetLine !== -1) {
                const uri = vscode.Uri.file(translationFilePath);
                const pos = new vscode.Position(targetLine, targetColumn);
                const location = new vscode.Location(uri, pos);
                
                this.outputChannel.appendLine(`Found translation at line ${targetLine + 1}, column ${targetColumn + 1}`);
                return location;
            }

        } catch (error) {
            this.outputChannel.appendLine(`Error in definition provider: ${error.message}`);
        }

        return null;
    }
}

class TranslationDocumentLinkProvider {
    provideDocumentLinks(document, token) {
        const links = [];
        const text = document.getText();
        const lines = text.split('\n');

        // Regular expression to match translation keys
        const translationKeyRegex = /[A-Z_][A-Z0-9_.]*[A-Z0-9_]/g;

        lines.forEach((line, lineIndex) => {
            let match;
            while ((match = translationKeyRegex.exec(line)) !== null) {
                const translationKey = match[0];
                const startPos = new vscode.Position(lineIndex, match.index);
                const endPos = new vscode.Position(lineIndex, match.index + match[0].length);
                const range = new vscode.Range(startPos, endPos);

                // Create a document link with a custom URI scheme
                const uri = vscode.Uri.parse(`angular-translate://navigate/${translationKey}`);
                const link = new vscode.DocumentLink(range, uri);
                link.tooltip = `Ctrl+Click to navigate to translation: ${translationKey}`;
                
                links.push(link);
            }
        });

        return links;
    }

    resolveDocumentLink(link, token) {
        return link;
    }
}

function deactivate() {}

module.exports = {
    activate,
    deactivate
};