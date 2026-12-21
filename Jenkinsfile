// A Multibranch job restricted to reviewed main. AWS credentials come from
// dedicated release agents, never the verification node or the controller.
def checkTarget(String target) {
    withEnv(["EXPECTED_ENVIRONMENT=${target}"]) {
        sh '''
            set -eu
            test "$DEPLOY_ENVIRONMENT" = "$EXPECTED_ENVIRONMENT"
            : "${AWS_REGION:?}" "${AWS_ACCOUNT_ID:?}" "${SITE_URL:?}" "${ECS_CLUSTER:?}" "${ECS_SERVICE:?}" "${SETUP_FAMILY:?}"
            account="$(aws sts get-caller-identity --query Account --output text)"
            test "$account" = "$AWS_ACCOUNT_ID"
        '''
    }
}

def deployImages() {
    sh '''
        set -eu
        APP_IMAGE="$(sed -n 's/^app=//p' release-images.txt)"
        SETUP_IMAGE="$(sed -n 's/^setup=//p' release-images.txt)"
        export APP_IMAGE SETUP_IMAGE
        bash scripts/deploy-ecs.sh
    '''
}

pipeline {
    agent none
    options {
        skipDefaultCheckout()
        disableConcurrentBuilds()
        disableRestartFromStage()
        buildDiscarder(logRotator(numToKeepStr: '25'))
    }
    parameters {
        choice(name: 'RELEASE', choices: ['verify', 'staging', 'production'],
               description: 'Production requires staging checks and an explicit approval.')
    }
    stages {
        stage('Verify') {
            agent { label 'puukie-ci' }
            options { timeout(time: 30, unit: 'MINUTES') }
            stages {
                stage('Checkout and install') {
                    steps {
                        deleteDir()
                        checkout scm
                        script {
                            env.VERIFIED_COMMIT = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                        }
                        sh '''
                            set -eu
                            node -e 'if (process.versions.node.split(".")[0] !== "24") process.exit(1)'
                            docker compose version
                            for script in scripts/*.sh; do bash -n "$script"; done
                            npm ci
                        '''
                    }
                }
                stage('Payment integration') {
                    steps { sh 'bash scripts/test-payments.sh' }
                }
                stage('Build') {
                    steps { sh 'npm run build' }
                }
                stage('Docker smoke test') {
                    steps { sh 'bash scripts/smoke-compose.sh' }
                }
            }
            post { always { deleteDir() } }
        }

        stage('Publish and deploy staging') {
            when {
                beforeAgent true
                branch 'main'
                expression { params.RELEASE in ['staging', 'production'] }
            }
            agent { label 'puukie-staging' }
            options { timeout(time: 40, unit: 'MINUTES') }
            steps {
                deleteDir()
                checkout scm
                sh 'test "$(git rev-parse HEAD)" = "$VERIFIED_COMMIT"'
                checkTarget('staging')
                sh '''
                    set -eu
                    export RELEASE_TAG="jenkins-$VERIFIED_COMMIT-$BUILD_NUMBER-$(openssl rand -hex 4)"
                    export IMAGE_OUTPUT=release-images.txt
                    : > "$IMAGE_OUTPUT"
                    bash scripts/publish-images.sh
                '''
                archiveArtifacts artifacts: 'release-images.txt', fingerprint: true
                deployImages()
                stash name: 'staged', includes: 'release-images.txt,scripts/deploy-ecs.sh'
            }
            post { always { deleteDir() } }
        }

        stage('Approve production') {
            when {
                branch 'main'
                expression { params.RELEASE == 'production' }
            }
            steps {
                timeout(time: 30, unit: 'MINUTES') {
                    input message: "Promote the staged digests for ${env.VERIFIED_COMMIT}? Verify the archived images, staging checks and rollback plan.",
                          ok: 'Deploy production', submitter: 'puukie-release-managers'
                }
            }
        }

        stage('Promote production') {
            when {
                beforeAgent true
                branch 'main'
                expression { params.RELEASE == 'production' }
            }
            agent { label 'puukie-production' }
            options { timeout(time: 30, unit: 'MINUTES') }
            steps {
                deleteDir()
                unstash 'staged'
                checkTarget('production')
                deployImages()
            }
            post { always { deleteDir() } }
        }
    }
}
