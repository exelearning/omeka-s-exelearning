<?php

declare(strict_types=1);

namespace ExeLearningTest;

use PHPUnit\Framework\TestCase;

/**
 * The editor serves its new-tab (fullscreen) preview only through its preview
 * Service Worker. The bootstrap used to replace navigator.serviceWorker.register
 * with a stub, which left that button dead (exelearning/exelearning issue 2773).
 * The editor handles a rejected registration by itself, so nothing loaded into
 * the editor document may override the registration.
 */
class EditorBootstrapTemplateTest extends TestCase
{
    /**
     * Both run inside the editor document: the template inlines its
     * configuration script and injects the bridge script before </head>.
     */
    public function editorDocumentScriptProvider(): array
    {
        return [
            'bootstrap template' => ['view/exelearning/editor-bootstrap.phtml'],
            'bridge script' => ['asset/js/omeka-exe-bridge.js'],
        ];
    }

    /**
     * @dataProvider editorDocumentScriptProvider
     */
    public function testEditorDocumentDoesNotOverrideServiceWorkerRegistration(string $path): void
    {
        $source = file_get_contents(dirname(__DIR__, 2) . '/' . $path);

        $this->assertIsString($source);
        // Assignment in dot or bracket notation, on the instance or the
        // prototype; a comparison such as `register === undefined` is fine.
        $this->assertDoesNotMatchRegularExpression(
            '/(?:serviceWorker|ServiceWorkerContainer\s*\.\s*prototype)\s*'
            . '(?:\.\s*register|\[\s*[\'"]register[\'"]\s*\])\s*=(?!=)/',
            $source
        );
        // Redefinition of register, or of navigator.serviceWorker itself.
        $this->assertDoesNotMatchRegularExpression(
            '/defineProperty\s*\(\s*(?:(?:window\s*\.\s*)?navigator\s*,\s*[\'"]serviceWorker[\'"]'
            . '|(?:navigator\s*\.\s*serviceWorker|ServiceWorkerContainer\s*\.\s*prototype)\s*,\s*[\'"]register[\'"])/',
            $source
        );
    }
}
